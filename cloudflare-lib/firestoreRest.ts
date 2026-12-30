import { ALLOWED_COLLECTIONS, ApiError, ID_PATTERN } from './types';

type FirestoreValue =
  | { nullValue: null }
  | { booleanValue: boolean }
  | { integerValue: string }
  | { doubleValue: number }
  | { stringValue: string }
  | { timestampValue: string }
  | { arrayValue: { values?: FirestoreValue[] } }
  | { mapValue: { fields?: Record<string, FirestoreValue> } };

interface RawFirestoreDocument {
  name: string;
  fields?: Record<string, FirestoreValue>;
  createTime?: string;
  updateTime?: string;
}

export interface FirestoreDocSnapshot {
  exists: boolean;
  id: string;
  data: Record<string, unknown> | null;
  statusMessage?: string;
}

interface FieldTransform {
  fieldPath: string;
  setToServerValue: 'REQUEST_TIME';
}

interface FirestoreWrite {
  update?: {
    name: string;
    fields: Record<string, FirestoreValue>;
  };
  updateMask?: {
    fieldPaths: string[];
  };
  transform?: {
    document: string;
    fieldTransforms: FieldTransform[];
  };
  delete?: string;
  currentDocument?: {
    exists?: boolean;
  };
  updateTransforms?: FieldTransform[];
}

export const SERVER_TIMESTAMP = Symbol('SERVER_TIMESTAMP');

function assertValidPath(collection: string, docId: string): void {
  if (!ALLOWED_COLLECTIONS.has(collection)) {
    throw new ApiError('invalid-argument', `Disallowed collection "${collection}".`);
  }
  if (!ID_PATTERN.test(docId)) {
    throw new ApiError('invalid-argument', 'Invalid document identifier.');
  }
}

function encodeValue(value: unknown): FirestoreValue {
  if (value === null || value === undefined) {
    return { nullValue: null };
  }
  if (typeof value === 'boolean') {
    return { booleanValue: value };
  }
  if (typeof value === 'number') {
    if (Number.isInteger(value)) {
      return { integerValue: String(value) };
    }
    return { doubleValue: value };
  }
  if (typeof value === 'string') {
    return { stringValue: value };
  }
  if (value instanceof Date) {
    return { timestampValue: value.toISOString() };
  }
  if (Array.isArray(value)) {
    return { arrayValue: { values: value.map(encodeValue) } };
  }
  if (typeof value === 'object') {
    return { mapValue: { fields: encodePlainObject(value as Record<string, unknown>) } };
  }
  return { stringValue: String(value) };
}

function encodePlainObject(obj: Record<string, unknown>): Record<string, FirestoreValue> {
  const fields: Record<string, FirestoreValue> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v === undefined || v === SERVER_TIMESTAMP) continue;
    fields[k] = encodeValue(v);
  }
  return fields;
}

function splitFieldsAndTransforms(data: Record<string, unknown>): {
  fields: Record<string, FirestoreValue>;
  fieldPaths: string[];
  transforms: FieldTransform[];
} {
  const fields: Record<string, FirestoreValue> = {};
  const fieldPaths: string[] = [];
  const transforms: FieldTransform[] = [];

  for (const [key, value] of Object.entries(data)) {
    if (value === undefined) continue;
    if (value === SERVER_TIMESTAMP) {
      transforms.push({ fieldPath: key, setToServerValue: 'REQUEST_TIME' });
    } else {
      fields[key] = encodeValue(value);
      fieldPaths.push(key);
    }
  }
  return { fields, fieldPaths, transforms };
}

function decodeValue(value: FirestoreValue): unknown {
  if ('nullValue' in value) return null;
  if ('booleanValue' in value) return value.booleanValue;
  if ('integerValue' in value) return Number(value.integerValue);
  if ('doubleValue' in value) return Number(value.doubleValue);
  if ('stringValue' in value) return value.stringValue;
  if ('timestampValue' in value) return value.timestampValue;
  if ('arrayValue' in value) {
    return Array.isArray(value.arrayValue.values)
      ? value.arrayValue.values.map(decodeValue)
      : [];
  }
  if ('mapValue' in value) {
    return decodeFields(value.mapValue.fields);
  }
  return null;
}

function decodeFields(fields?: Record<string, FirestoreValue>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (!fields) return out;
  for (const [key, val] of Object.entries(fields)) {
    out[key] = decodeValue(val);
  }
  return out;
}

function parseFirestoreErrorMessage(text: string): { status?: string; message?: string } {
  try {
    const parsed = JSON.parse(text) as { error?: { status?: string; message?: string } };
    return {
      status: parsed.error?.status,
      message: parsed.error?.message,
    };
  } catch {
    return { message: text };
  }
}

export class FirestoreRestClient {
  private readonly accessToken: string;
  private readonly baseUrl: string;
  private readonly documentPrefix: string;

  constructor(projectId: string, databaseId: string, accessToken: string) {
    this.accessToken = accessToken;
    this.documentPrefix = `projects/${projectId}/databases/${databaseId}/documents`;
    this.baseUrl = `https://firestore.googleapis.com/v1/${this.documentPrefix}`;
  }

  private docName(collection: string, docId: string): string {
    assertValidPath(collection, docId);
    return `${this.documentPrefix}/${collection}/${docId}`;
  }

  private headers(): Record<string, string> {
    return {
      Authorization: `Bearer ${this.accessToken}`,
      'Content-Type': 'application/json',
    };
  }

  async get(
    collection: string,
    docId: string,
    transactionId?: string
  ): Promise<FirestoreDocSnapshot> {
    assertValidPath(collection, docId);
    const qs = transactionId ? `?transaction=${encodeURIComponent(transactionId)}` : '';
    const res = await fetch(`${this.baseUrl}/${collection}/${docId}${qs}`, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${this.accessToken}`,
      },
    });

    if (res.status === 404) {
      const err = parseFirestoreErrorMessage(await res.text());
      return {
        exists: false,
        id: docId,
        data: null,
        statusMessage: err.message,
      };
    }
    if (!res.ok) {
      const err = parseFirestoreErrorMessage(await res.text());
      throw new ApiError('internal', err.message || 'Firestore read failed.');
    }

    const raw = (await res.json()) as RawFirestoreDocument;
    return {
      exists: true,
      id: docId,
      data: decodeFields(raw.fields),
    };
  }

  async list(collection: string, maxRows = 100): Promise<FirestoreDocSnapshot[]> {
    if (!ALLOWED_COLLECTIONS.has(collection)) {
      throw new ApiError('invalid-argument', `Disallowed collection "${collection}".`);
    }
    const pageSize = Math.max(1, Math.min(200, Math.floor(maxRows)));
    const res = await fetch(`${this.baseUrl}/${collection}?pageSize=${pageSize}`, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${this.accessToken}`,
      },
    });

    if (res.status === 404) {
      return [];
    }
    if (!res.ok) {
      const err = parseFirestoreErrorMessage(await res.text());
      throw new ApiError('internal', err.message || 'Firestore list query failed.');
    }

    const body = (await res.json()) as { documents?: RawFirestoreDocument[] };
    const docs = Array.isArray(body.documents) ? body.documents : [];
    return docs.map((raw) => {
      const parts = raw.name.split('/');
      const docId = parts[parts.length - 1] || '';
      return {
        exists: true,
        id: docId,
        data: decodeFields(raw.fields),
      };
    });
  }

  async listSubcollection(
    collection: string,
    docId: string,
    subCollection: string,
    maxRows = 25
  ): Promise<FirestoreDocSnapshot[]> {
    if (!ALLOWED_COLLECTIONS.has(collection)) {
      throw new ApiError('invalid-argument', `Disallowed collection "${collection}".`);
    }
    if (!/^[a-zA-Z0-9_-]{1,128}$/.test(docId) || !/^[a-zA-Z0-9_]{1,64}$/.test(subCollection)) {
      throw new ApiError('invalid-argument', 'Invalid subcollection path.');
    }
    const pageSize = Math.max(1, Math.min(100, Math.floor(maxRows)));
    const url = `${this.baseUrl}/${collection}/${encodeURIComponent(docId)}/${subCollection}?pageSize=${pageSize}`;
    const res = await fetch(url, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${this.accessToken}`,
      },
    });

    if (res.status === 404) {
      return [];
    }
    if (!res.ok) {
      const err = parseFirestoreErrorMessage(await res.text());
      throw new ApiError('internal', err.message || 'Firestore subcollection list query failed.');
    }

    const body = (await res.json()) as { documents?: RawFirestoreDocument[] };
    const docs = Array.isArray(body.documents) ? body.documents : [];
    return docs.map((raw) => {
      const parts = raw.name.split('/');
      const id = parts[parts.length - 1] || '';
      return {
        exists: true,
        id,
        data: decodeFields(raw.fields),
      };
    });
  }

  async queryByEquals(
    collection: string,
    fieldPath: string,
    value: string,
    maxRows = 50
  ): Promise<FirestoreDocSnapshot[]> {
    if (!ALLOWED_COLLECTIONS.has(collection)) {
      throw new ApiError('invalid-argument', `Disallowed collection "${collection}".`);
    }
    if (!/^[a-zA-Z0-9_]{1,64}$/.test(fieldPath)) {
      throw new ApiError('invalid-argument', 'Invalid query field.');
    }
    const limit = Math.max(1, Math.min(100, Math.floor(maxRows)));
    const res = await fetch(`${this.baseUrl}:runQuery`, {
      method: 'POST',
      headers: this.headers(),
      body: JSON.stringify({
        structuredQuery: {
          from: [{ collectionId: collection }],
          where: {
            fieldFilter: {
              field: { fieldPath },
              op: 'EQUAL',
              value: { stringValue: value },
            },
          },
          limit,
        },
      }),
    });

    if (!res.ok) {
      const err = parseFirestoreErrorMessage(await res.text());
      throw new ApiError('internal', err.message || 'Firestore query failed.');
    }

    const rows = (await res.json()) as Array<{ document?: RawFirestoreDocument }>;
    return rows
      .filter((row): row is { document: RawFirestoreDocument } => Boolean(row.document?.name))
      .map((row) => {
        const parts = row.document.name.split('/');
        const docId = parts[parts.length - 1] || '';
        return {
          exists: true,
          id: docId,
          data: decodeFields(row.document.fields),
        };
      });
  }

  async count(collection: string): Promise<number> {
    if (!ALLOWED_COLLECTIONS.has(collection)) {
      throw new ApiError('invalid-argument', `Disallowed collection "${collection}".`);
    }
    const res = await fetch(`${this.baseUrl}:runAggregationQuery`, {
      method: 'POST',
      headers: this.headers(),
      body: JSON.stringify({
        structuredAggregationQuery: {
          structuredQuery: {
            from: [{ collectionId: collection }],
          },
          aggregations: [{ alias: 'total', count: {} }],
        },
      }),
    });

    if (!res.ok) {
      const err = parseFirestoreErrorMessage(await res.text());
      throw new ApiError('internal', err.message || 'Firestore count query failed.');
    }

    const rows = (await res.json()) as Array<{
      result?: {
        aggregateFields?: {
          total?: { integerValue?: string };
        };
      };
    }>;
    const rawCount = rows[0]?.result?.aggregateFields?.total?.integerValue;
    const parsed = rawCount ? Number(rawCount) : 0;
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
  }

  private buildCreateWrite(
    collection: string,
    docId: string,
    data: Record<string, unknown>
  ): FirestoreWrite {
    const { fields, transforms } = splitFieldsAndTransforms(data);
    return {
      update: {
        name: this.docName(collection, docId),
        fields,
      },
      currentDocument: { exists: false },
      ...(transforms.length > 0 ? { updateTransforms: transforms } : {}),
    };
  }

  private buildUpdateWrite(
    collection: string,
    docId: string,
    data: Record<string, unknown>
  ): FirestoreWrite {
    const { fields, fieldPaths, transforms } = splitFieldsAndTransforms(data);
    const docName = this.docName(collection, docId);
    if (fieldPaths.length === 0 && transforms.length > 0) {
      return {
        transform: {
          document: docName,
          fieldTransforms: transforms,
        },
        currentDocument: { exists: true },
      };
    }
    return {
      update: {
        name: docName,
        fields,
      },
      updateMask: { fieldPaths },
      currentDocument: { exists: true },
      ...(transforms.length > 0 ? { updateTransforms: transforms } : {}),
    };
  }

  private buildDeleteWrite(collection: string, docId: string): FirestoreWrite {
    return {
      delete: this.docName(collection, docId),
      currentDocument: { exists: true },
    };
  }

  private async commitWrites(writes: FirestoreWrite[], transactionId?: string): Promise<void> {
    const payload: Record<string, unknown> = { writes };
    if (transactionId) {
      payload.transaction = transactionId;
    }

    const res = await fetch(`${this.baseUrl}:commit`, {
      method: 'POST',
      headers: this.headers(),
      body: JSON.stringify(payload),
    });

    if (!res.ok) {
      const text = await res.text();
      const err = parseFirestoreErrorMessage(text);
      const lower = (err.message ?? '').toLowerCase();
      if (res.status === 409 || err.status === 'ALREADY_EXISTS' || lower.includes('already exists')) {
        if (err.status === 'ABORTED' || lower.includes('aborted')) {
          throw new ApiError('failed-precondition', 'Concurrent database modification. Please retry.', 409);
        }
        throw new ApiError('already-exists', err.message || 'Document already exists.');
      }
      if (res.status === 404 || err.status === 'NOT_FOUND') {
        throw new ApiError('not-found', err.message || 'Document not found.');
      }
      throw new ApiError('internal', err.message || 'Firestore commit failed.');
    }
  }

  async create(collection: string, docId: string, data: Record<string, unknown>): Promise<void> {
    await this.commitWrites([this.buildCreateWrite(collection, docId, data)]);
  }

  async update(collection: string, docId: string, data: Record<string, unknown>): Promise<void> {
    await this.commitWrites([this.buildUpdateWrite(collection, docId, data)]);
  }

  async delete(collection: string, docId: string): Promise<void> {
    await this.commitWrites([this.buildDeleteWrite(collection, docId)]);
  }

  async deleteSubdocument(
    parentCollection: 'communityPosts',
    parentId: string,
    subCollection: 'comments',
    subId: string
  ): Promise<void> {
    if (parentCollection !== 'communityPosts' || subCollection !== 'comments') {
      throw new ApiError('invalid-argument', 'Disallowed subcollection path.');
    }
    if (!ID_PATTERN.test(parentId) || !ID_PATTERN.test(subId)) {
      throw new ApiError('invalid-argument', 'Invalid document identifier.');
    }
    const docName = `${this.documentPrefix}/${parentCollection}/${parentId}/${subCollection}/${subId}`;
    await this.commitWrites([{ delete: docName, currentDocument: { exists: true } }]);
  }

  async getCommunityPostImage(postId: string, imageId: string): Promise<FirestoreDocSnapshot> {
    if (!ID_PATTERN.test(postId) || !ID_PATTERN.test(imageId)) {
      throw new ApiError('invalid-argument', 'Invalid post or image identifier.');
    }
    const res = await fetch(
      `${this.baseUrl}/communityPosts/${encodeURIComponent(postId)}/images/${encodeURIComponent(imageId)}`,
      {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${this.accessToken}`,
        },
      }
    );
    if (res.status === 404) {
      return { exists: false, id: imageId, data: null };
    }
    if (!res.ok) {
      const err = parseFirestoreErrorMessage(await res.text());
      throw new ApiError('internal', err.message || 'Failed to read post image.');
    }
    const raw = (await res.json()) as RawFirestoreDocument;
    return {
      exists: true,
      id: imageId,
      data: decodeFields(raw.fields),
    };
  }

  async deleteCommunityPostImage(postId: string, imageId: string): Promise<void> {
    if (!ID_PATTERN.test(postId) || !ID_PATTERN.test(imageId)) {
      throw new ApiError('invalid-argument', 'Invalid post or image identifier.');
    }
    const docName = `${this.documentPrefix}/communityPosts/${postId}/images/${imageId}`;
    await this.commitWrites([{ delete: docName, currentDocument: { exists: true } }]);
  }

  private assertValidSubpath(
    parentCollection: 'supportReports' | 'users',
    parentId: string,
    subCollection: 'attachments' | 'strictOverrides',
    subId: string
  ): void {
    const allowed =
      (parentCollection === 'supportReports' && subCollection === 'attachments') ||
      (parentCollection === 'users' && subCollection === 'strictOverrides');
    if (!allowed) {
      throw new ApiError('invalid-argument', 'Disallowed subcollection path.');
    }
    if (!ID_PATTERN.test(parentId) || !ID_PATTERN.test(subId)) {
      throw new ApiError('invalid-argument', 'Invalid document identifier.');
    }
  }

  private subDocName(
    parentCollection: 'supportReports' | 'users',
    parentId: string,
    subCollection: 'attachments' | 'strictOverrides',
    subId: string
  ): string {
    this.assertValidSubpath(parentCollection, parentId, subCollection, subId);
    return `${this.documentPrefix}/${parentCollection}/${parentId}/${subCollection}/${subId}`;
  }

  private buildCreateSubWrite(
    parentCollection: 'supportReports' | 'users',
    parentId: string,
    subCollection: 'attachments' | 'strictOverrides',
    subId: string,
    data: Record<string, unknown>
  ): FirestoreWrite {
    const { fields, transforms } = splitFieldsAndTransforms(data);
    return {
      update: {
        name: this.subDocName(parentCollection, parentId, subCollection, subId),
        fields,
      },
      currentDocument: { exists: false },
      ...(transforms.length > 0 ? { updateTransforms: transforms } : {}),
    };
  }

  private buildUpdateSubWrite(
    parentCollection: 'supportReports' | 'users',
    parentId: string,
    subCollection: 'attachments' | 'strictOverrides',
    subId: string,
    data: Record<string, unknown>
  ): FirestoreWrite {
    const { fields, fieldPaths, transforms } = splitFieldsAndTransforms(data);
    const docName = this.subDocName(parentCollection, parentId, subCollection, subId);
    if (fieldPaths.length === 0 && transforms.length > 0) {
      return {
        transform: {
          document: docName,
          fieldTransforms: transforms,
        },
        currentDocument: { exists: true },
      };
    }
    return {
      update: {
        name: docName,
        fields,
      },
      updateMask: { fieldPaths },
      currentDocument: { exists: true },
      ...(transforms.length > 0 ? { updateTransforms: transforms } : {}),
    };
  }

  async getSubdocument(
    parentCollection: 'supportReports' | 'users',
    parentId: string,
    subCollection: 'attachments' | 'strictOverrides',
    subId: string,
    transactionId?: string
  ): Promise<FirestoreDocSnapshot> {
    this.assertValidSubpath(parentCollection, parentId, subCollection, subId);
    const qs = transactionId ? `?transaction=${encodeURIComponent(transactionId)}` : '';
    const res = await fetch(
      `${this.baseUrl}/${parentCollection}/${encodeURIComponent(parentId)}/${subCollection}/${encodeURIComponent(subId)}${qs}`,
      {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${this.accessToken}`,
        },
      }
    );

    if (res.status === 404) {
      const err = parseFirestoreErrorMessage(await res.text());
      return {
        exists: false,
        id: subId,
        data: null,
        statusMessage: err.message,
      };
    }
    if (!res.ok) {
      const err = parseFirestoreErrorMessage(await res.text());
      throw new ApiError('internal', err.message || 'Firestore subdocument read failed.');
    }

    const raw = (await res.json()) as RawFirestoreDocument;
    return {
      exists: true,
      id: subId,
      data: decodeFields(raw.fields),
    };
  }

  async createSubdocument(
    parentCollection: 'supportReports' | 'users',
    parentId: string,
    subCollection: 'attachments' | 'strictOverrides',
    subId: string,
    data: Record<string, unknown>
  ): Promise<void> {
    await this.commitWrites([
      this.buildCreateSubWrite(parentCollection, parentId, subCollection, subId, data),
    ]);
  }

  async updateSubdocument(
    parentCollection: 'supportReports' | 'users',
    parentId: string,
    subCollection: 'attachments' | 'strictOverrides',
    subId: string,
    data: Record<string, unknown>
  ): Promise<void> {
    await this.commitWrites([
      this.buildUpdateSubWrite(parentCollection, parentId, subCollection, subId, data),
    ]);
  }

  async runTransaction<T>(
    fn: (tx: {
      get: (collection: string, docId: string) => Promise<FirestoreDocSnapshot>;
      getSubdocument: (
        parentCollection: 'supportReports' | 'users',
        parentId: string,
        subCollection: 'attachments' | 'strictOverrides',
        subId: string
      ) => Promise<FirestoreDocSnapshot>;
      create: (collection: string, docId: string, data: Record<string, unknown>) => void;
      createSubdocument: (
        parentCollection: 'supportReports' | 'users',
        parentId: string,
        subCollection: 'attachments' | 'strictOverrides',
        subId: string,
        data: Record<string, unknown>
      ) => void;
      update: (collection: string, docId: string, data: Record<string, unknown>) => void;
      updateSubdocument: (
        parentCollection: 'supportReports' | 'users',
        parentId: string,
        subCollection: 'attachments' | 'strictOverrides',
        subId: string,
        data: Record<string, unknown>
      ) => void;
      delete: (collection: string, docId: string) => void;
    }) => Promise<T>
  ): Promise<T> {
    const beginRes = await fetch(`${this.baseUrl}:beginTransaction`, {
      method: 'POST',
      headers: this.headers(),
      body: JSON.stringify({ options: { readWrite: {} } }),
    });

    if (!beginRes.ok) {
      const err = parseFirestoreErrorMessage(await beginRes.text());
      throw new ApiError('internal', err.message || 'Failed to begin Firestore transaction.');
    }

    const { transaction } = (await beginRes.json()) as { transaction?: string };
    if (!transaction) {
      throw new ApiError('internal', 'Firestore did not return a transaction token.');
    }

    const writes: FirestoreWrite[] = [];
    const txApi = {
      get: (collection: string, docId: string) => this.get(collection, docId, transaction),
      getSubdocument: (
        parentCollection: 'supportReports' | 'users',
        parentId: string,
        subCollection: 'attachments' | 'strictOverrides',
        subId: string
      ) => this.getSubdocument(parentCollection, parentId, subCollection, subId, transaction),
      create: (collection: string, docId: string, data: Record<string, unknown>) => {
        writes.push(this.buildCreateWrite(collection, docId, data));
      },
      createSubdocument: (
        parentCollection: 'supportReports' | 'users',
        parentId: string,
        subCollection: 'attachments' | 'strictOverrides',
        subId: string,
        data: Record<string, unknown>
      ) => {
        writes.push(this.buildCreateSubWrite(parentCollection, parentId, subCollection, subId, data));
      },
      update: (collection: string, docId: string, data: Record<string, unknown>) => {
        writes.push(this.buildUpdateWrite(collection, docId, data));
      },
      updateSubdocument: (
        parentCollection: 'supportReports' | 'users',
        parentId: string,
        subCollection: 'attachments' | 'strictOverrides',
        subId: string,
        data: Record<string, unknown>
      ) => {
        writes.push(this.buildUpdateSubWrite(parentCollection, parentId, subCollection, subId, data));
      },
      delete: (collection: string, docId: string) => {
        writes.push(this.buildDeleteWrite(collection, docId));
      },
    };

    try {
      const result = await fn(txApi);
      if (writes.length > 0) {
        await this.commitWrites(writes, transaction);
      } else {
        await fetch(`${this.baseUrl}:rollback`, {
          method: 'POST',
          headers: this.headers(),
          body: JSON.stringify({ transaction }),
        }).catch(() => undefined);
      }
      return result;
    } catch (error) {
      await fetch(`${this.baseUrl}:rollback`, {
        method: 'POST',
        headers: this.headers(),
        body: JSON.stringify({ transaction }),
      }).catch(() => undefined);
      throw error;
    }
  }
}
