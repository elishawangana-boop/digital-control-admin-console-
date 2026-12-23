import { ApiError } from './types';

export interface AuthUserRecord {
  uid: string;
  email: string;
  emailVerified: boolean;
  disabled: boolean;
}

interface RawAuthAccount {
  localId?: string;
  email?: string;
  emailVerified?: boolean;
  disabled?: boolean;
}

export class IdentityToolkitClient {
  private readonly baseUrl: string;
  private readonly accessToken: string;

  constructor(projectId: string, accessToken: string) {
    this.baseUrl = `https://identitytoolkit.googleapis.com/v1/projects/${projectId}`;
    this.accessToken = accessToken;
  }

  private headers(): Record<string, string> {
    return {
      Authorization: `Bearer ${this.accessToken}`,
      'Content-Type': 'application/json',
    };
  }

  private async lookup(payload: Record<string, string[]>): Promise<AuthUserRecord | null> {
    const res = await fetch(`${this.baseUrl}/accounts:lookup`, {
      method: 'POST',
      headers: this.headers(),
      body: JSON.stringify(payload),
    });

    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw new ApiError('internal', text || 'Firebase Auth account lookup failed.');
    }

    const body = (await res.json()) as { users?: RawAuthAccount[] };
    const user = Array.isArray(body.users) ? body.users[0] : undefined;
    if (!user || !user.localId) {
      return null;
    }

    return {
      uid: user.localId,
      email: typeof user.email === 'string' ? user.email : '',
      emailVerified: user.emailVerified === true,
      disabled: user.disabled === true,
    };
  }

  async getUserByEmail(email: string): Promise<AuthUserRecord | null> {
    return this.lookup({ email: [email] });
  }

  async getUserByUid(uid: string): Promise<AuthUserRecord | null> {
    return this.lookup({ localId: [uid] });
  }

  async revokeRefreshTokens(uid: string): Promise<void> {
    const validSince = String(Math.floor(Date.now() / 1000));
    const res = await fetch(`${this.baseUrl}/accounts:update`, {
      method: 'POST',
      headers: this.headers(),
      body: JSON.stringify({
        localId: uid,
        validSince,
      }),
    });

    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw new ApiError('internal', text || 'Failed to revoke Firebase Auth refresh tokens.');
    }
  }
}
