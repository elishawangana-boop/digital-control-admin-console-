# Digital Control — Android App Integration Guide

This guide connects your **Digital Control Android app** directly to the new free Cloudflare Pages backend at:

```
https://digital-control-admin-console.pages.dev
```

You do **not** need to upgrade Firebase to Blaze and you do **not** need to weaken your Firestore security rules. Your 4 existing community notification triggers (`onCommunityPostCreated`, `onCommunityAnnouncementCreated`, `onCommunityCommentCreated`, `onCommunityLikeCreated`) continue working untouched.

---

## 1. Enable Live Push Delivery (One-Time Google Cloud Step)

Your Admin Console's **Notifications** page now sends real push notifications via **FCM HTTP v1**. To allow it to send pushes from Cloudflare:

1. Open [Google Cloud Console → IAM](https://console.cloud.google.com/iam-admin/iam?project=gen-lang-client-0268692725).
2. Find `dc-admin-cf-backend@gen-lang-client-0268692725.iam.gserviceaccount.com` and click the **pencil (Edit)** icon.
3. Click **+ Add another role**.
4. Choose **Firebase Cloud Messaging Admin** (`roles/firebasecloudmessaging.admin`).
5. Click **Save**.

Until you add this role, announcements are still saved safely with status `queued` and a clear note telling you what to enable.

---

## 2. Read App Configuration (Maintenance Mode & Feature Toggles)

Your Admin Console's **App Configuration** page writes to `/appConfiguration/global`. Your Android app can read those toggles safely via:

```
GET https://digital-control-admin-console.pages.dev/api/getPublicConfig
```

Example JSON response:

```json
{
  "data": {
    "maintenanceMode": false,
    "communityEnabled": true,
    "supportSubmissionEnabled": true,
    "announcementsEnabled": true,
    "minimumAndroidVersion": "",
    "latestAndroidVersion": "",
    "updatedAt": "2026-12-23T12:00:00Z"
  }
}
```

### Copy-Paste Kotlin Helper (`RemoteConfigClient.kt`)

```kotlin
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL

data class PublicAppConfig(
    val maintenanceMode: Boolean = false,
    val communityEnabled: Boolean = true,
    val supportSubmissionEnabled: Boolean = true,
    val announcementsEnabled: Boolean = true,
    val minimumAndroidVersion: String = "",
    val latestAndroidVersion: String = ""
)

object RemoteConfigClient {
    private const val ENDPOINT =
        "https://digital-control-admin-console.pages.dev/api/getPublicConfig"

    suspend fun fetchConfig(): PublicAppConfig = withContext(Dispatchers.IO) {
        try {
            val connection = (URL(ENDPOINT).openConnection() as HttpURLConnection).apply {
                requestMethod = "GET"
                connectTimeout = 5000
                readTimeout = 5000
            }
            val body = connection.inputStream.bufferedReader().use { it.readText() }
            val data = JSONObject(body).optJSONObject("data") ?: return@withContext PublicAppConfig()
            PublicAppConfig(
                maintenanceMode = data.optBoolean("maintenanceMode", false),
                communityEnabled = data.optBoolean("communityEnabled", true),
                supportSubmissionEnabled = data.optBoolean("supportSubmissionEnabled", true),
                announcementsEnabled = data.optBoolean("announcementsEnabled", true),
                minimumAndroidVersion = data.optString("minimumAndroidVersion", ""),
                latestAndroidVersion = data.optString("latestAndroidVersion", "")
            )
        } catch (_: Exception) {
            // Fail open so users are never locked out when offline
            PublicAppConfig()
        }
    }
}
```

Call `RemoteConfigClient.fetchConfig()` when the app opens:
- If `config.maintenanceMode` is `true`, show a calm "Under Maintenance" screen.
- If `config.communityEnabled` is `false`, hide or pause the Community tab.
- If `config.supportSubmissionEnabled` is `false`, show a short message in the Contact Support screen.

---

## 3. Admin Announcements & FCM Push Setup

For **All users** / **Recently active users** broadcasts, the Admin Console publishes strictly the 4 fields (`title` 1–80 chars, `body` 1–400 chars, `createdBy`, `createdAt`) to the top-level collection:

```
communityAnnouncements/{notificationId}
```

- The Android app listens to `communityAnnouncements` ordered by `createdAt` descending and renders up to the **3 newest** items in the pinned **Official Announcements** card at the top of the Community Support feed.
- Writing to `communityAnnouncements` automatically triggers the existing **`onCommunityAnnouncementCreated`** Cloud Function, which delivers a data-only FCM message to topic:

```
community_announcements
```

No duplicate topic send is performed by the Admin Console.

For **Specific user** messages and **Support Centre replies**, the backend keeps the message private (never written to `communityAnnouncements`) and sends FCM HTTP v1 pushes to active device tokens stored in:

```
/users/{uid}/fcmTokens/{tokenSha256Hash}
```

(skipping any token doc with `enabled == false`), with fallback support for legacy top-level `fcmToken` / `fcmTokens` fields on `/users/{uid}`.

### Android Registration Summary

1. Subscribe devices to `community_announcements` after `POST_NOTIFICATIONS` permission is granted (Android 13+):
   ```kotlin
   FirebaseMessaging.getInstance().subscribeToTopic("community_announcements")
   ```
2. Save each device token under `/users/{uid}/fcmTokens/{tokenSha256Hash}` with `{ token, platform: "ANDROID", appVersion, enabled: true, createdAt, updatedAt }` and refresh it in `onNewToken`.

---

## 4. In-App "Contact Support" Form

Signed-in users can send help requests straight into your Admin Console's **Support Centre** via:

```
POST https://digital-control-admin-console.pages.dev/api/submitSupportTicket
Authorization: Bearer <Firebase ID Token>
Content-Type: application/json
```

Body:
```json
{
  "subject": "App lock question",
  "description": "My schedule did not turn on at 9pm."
}
```

### Copy-Paste Kotlin Helper (`SupportTicketClient.kt`)

```kotlin
import com.google.firebase.auth.FirebaseAuth
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.tasks.await
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL

object SupportTicketClient {
    private const val ENDPOINT =
        "https://digital-control-admin-console.pages.dev/api/submitSupportTicket"

    suspend fun submitTicket(subject: String, description: String): Result<String> =
        withContext(Dispatchers.IO) {
            try {
                val user = FirebaseAuth.getInstance().currentUser
                    ?: return@withContext Result.failure(Exception("Please sign in first."))
                val idToken = user.getIdToken(false).await().token
                    ?: return@withContext Result.failure(Exception("Could not verify your session."))

                val payload = JSONObject()
                    .put("subject", subject.trim())
                    .put("description", description.trim())
                    .toString()

                val conn = (URL(ENDPOINT).openConnection() as HttpURLConnection).apply {
                    requestMethod = "POST"
                    doOutput = true
                    connectTimeout = 8000
                    readTimeout = 8000
                    setRequestProperty("Content-Type", "application/json")
                    setRequestProperty("Authorization", "Bearer $idToken")
                }
                conn.outputStream.use { it.write(payload.toByteArray(Charsets.UTF_8)) }

                val code = conn.responseCode
                val stream = if (code in 200..299) conn.inputStream else conn.errorStream
                val text = stream?.bufferedReader()?.use { it.readText() }.orEmpty()
                val json = if (text.isNotBlank()) JSONObject(text) else JSONObject()

                if (code in 200..299) {
                    val caseId = json.optJSONObject("data")?.optString("caseId").orEmpty()
                    Result.success(caseId)
                } else {
                    val message = json.optJSONObject("error")?.optString("message")
                        ?.takeIf { it.isNotBlank() }
                        ?: "Could not send support request (HTTP $code)."
                    Result.failure(Exception(message))
                }
            } catch (e: Exception) {
                Result.failure(e)
            }
        }
}
```

Security note: The server reads the user's UID and email strictly from the verified Firebase ID token, enforces `supportSubmissionEnabled`, blocks duplicate identical submissions within the same hour, and writes an immutable entry to `/adminAuditLogs`.

### Read My Tickets & Admin Replies (`POST /api/listMySupportTickets`)

To let users check their submitted issues and read your replies inside the app:

```kotlin
suspend fun fetchMyTickets(): Result<JSONArray> = withContext(Dispatchers.IO) {
    try {
        val user = FirebaseAuth.getInstance().currentUser
            ?: return@withContext Result.failure(Exception("Please sign in first."))
        val idToken = user.getIdToken(false).await().token
            ?: return@withContext Result.failure(Exception("Could not verify your session."))

        val conn = (URL("https://digital-control-admin-console.pages.dev/api/listMySupportTickets")
            .openConnection() as HttpURLConnection).apply {
            requestMethod = "POST"
            doOutput = true
            connectTimeout = 8000
            readTimeout = 8000
            setRequestProperty("Content-Type", "application/json")
            setRequestProperty("Authorization", "Bearer $idToken")
        }
        conn.outputStream.use { it.write("{}".toByteArray(Charsets.UTF_8)) }

        val text = conn.inputStream.bufferedReader().use { it.readText() }
        val tickets = JSONObject(text).optJSONObject("data")?.optJSONArray("tickets") ?: JSONArray()
        Result.success(tickets)
    } catch (e: Exception) {
        Result.failure(e)
    }
}
```

Each ticket includes `caseId`, `subject`, `description`, `status`, `priority`, and a `replies` array (`senderName`, `body`, `createdAt`). Private admin `internalNotes` are never returned to the user.

---

## 5. Community Report Fields for Moderation Buttons

Your Admin Console's **Analytics → Community moderation** section lets you **Resolve** or **Dismiss** any document in `/communityReports`. To also show **Remove post** and **Remove comment** buttons, make sure reports created by your Android app include:

- `postId` (string) — ID of the document in `/communityPosts/{postId}`
- `commentId` (string, optional) — ID of the comment in `/communityPosts/{postId}/comments/{commentId}`
- `reason` (string) — short reason (e.g. `"Spam"`, `"Abusive language"`)
- `details` (string, optional) — extra description from the reporter
- `status` (string) — `"open"`

All moderation actions are strictly Owner-only and logged permanently in `/adminAuditLogs`.
