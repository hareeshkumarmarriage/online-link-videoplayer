# LinkPlay — Personal OneDrive setup

## Microsoft app registration

1. Open https://entra.microsoft.com/ and go to **Identity → Applications → App registrations → New registration**.
2. Name: **LinkPlay**.
3. Supported account types: **Personal Microsoft accounts only**.
4. Under Redirect URI, choose **Single-page application (SPA)** and add:
   - `https://online-link-videoplayer.vercel.app`
   - For local development: `http://localhost:5173`
5. Register the app and copy its **Application (client) ID**.
6. Under **API permissions**, add Microsoft Graph **Delegated** permissions:
   - `User.Read`
   - `Files.Read`
   No write permission is needed for playback.

## Vercel configuration

In the Vercel project **online-link-videoplayer**, open Settings → Environment Variables and add:

- Name: `VITE_MICROSOFT_CLIENT_ID`
- Value: the Application (client) ID copied above
- Environments: Production, Preview, Development

Redeploy after adding the variable. For local development, put the same value in a local `.env.local` file (do not commit that file).

## Use

Paste the original OneDrive **sharing link** into LinkPlay and choose Load video. The first use opens Microsoft's sign-in/consent popup. LinkPlay requests read-only access to files and resolves the shared link with Microsoft Graph. The video remains stored in OneDrive; Graph returns a temporary preauthenticated download URL used by the player.

## Audio-track note

This integration replaces the OneDrive iframe with a LinkPlay-controlled HTML video element. Browsers differ in whether they expose embedded MP4 audio tracks to JavaScript; Chrome often does not expose the native `audioTracks` API for MP4. Therefore the OneDrive connection and playback can work while the custom audio selector still cannot switch tracks for some MP4 files. Reliable alternate-audio selection requires a streaming/transcoding layer that produces HLS with alternate audio renditions. That is a separate processing service; it does not require storing a second permanent copy in OneDrive, but it does require compute to process the video.
