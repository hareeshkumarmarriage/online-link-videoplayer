import { PublicClientApplication } from "@azure/msal-browser";

const clientId = import.meta.env.VITE_MICROSOFT_CLIENT_ID;
const authority = "https://login.microsoftonline.com/consumers/";
const scopes = ["User.Read", "Files.Read"];

let msalPromise;

function getMsal() {
  if (!clientId) {
    throw new Error("OneDrive connection is not configured yet. Add VITE_MICROSOFT_CLIENT_ID in Vercel after registering the LinkPlay app with Microsoft.");
  }
  if (!msalPromise) {
    const app = new PublicClientApplication({
      auth: {
        clientId,
        authority,
        redirectUri: window.location.origin,
      },
      cache: { cacheLocation: "sessionStorage" },
    });
    msalPromise = app.initialize().then(async () => {
      const redirect = await app.handleRedirectPromise();
      if (redirect?.account) app.setActiveAccount(redirect.account);
      return app;
    });
  }
  return msalPromise;
}

async function getAccessToken() {
  const app = await getMsal();
  let account = app.getActiveAccount() || app.getAllAccounts()[0];
  if (!account) {
    const login = await app.loginPopup({ scopes });
    account = login.account;
    app.setActiveAccount(account);
  }
  try {
    const result = await app.acquireTokenSilent({ scopes, account });
    return result.accessToken;
  } catch {
    const result = await app.acquireTokenPopup({ scopes, account });
    return result.accessToken;
  }
}

function encodeSharingUrl(url) {
  const bytes = new TextEncoder().encode(url);
  let binary = "";
  bytes.forEach(byte => { binary += String.fromCharCode(byte); });
  return "u!" + btoa(binary).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}

export async function connectAndResolveOneDriveVideo(sharingUrl) {
  const token = await getAccessToken();
  const shareId = encodeSharingUrl(sharingUrl);
  const endpoint = "https://graph.microsoft.com/v1.0/shares/" +
    encodeURIComponent(shareId) +
    "/driveItem?$select=id,name,size,file,video,@microsoft.graph.downloadUrl";
  const response = await fetch(endpoint, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!response.ok) {
    const details = await response.json().catch(() => ({}));
    throw new Error(details.error?.message || `Microsoft Graph could not open this shared video (HTTP ${response.status}). Check that the link is accessible to the signed-in Microsoft account.`);
  }
  const item = await response.json();
  const downloadUrl = item["@microsoft.graph.downloadUrl"];
  if (!downloadUrl) {
    throw new Error("OneDrive returned the file details but not a playable download URL. Check the sharing permission and try again.");
  }
  if (!item.file) throw new Error("The OneDrive link does not point to a file. Please paste a shared video file link.");
  return {
    name: item.name || "OneDrive video",
    size: item.size || 0,
    downloadUrl,
    accessToken: token,
    video: item.video || null,
  };
}
