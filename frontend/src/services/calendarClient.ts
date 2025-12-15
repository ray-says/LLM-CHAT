export type ConnectionStatus = {
  connected: boolean
  tools: string[] // ['calendar', 'gmail']
}

export async function fetchConnectionStatus(): Promise<ConnectionStatus> {
  const res = await fetch("/api/auth/status", { credentials: "include" });
  if (!res.ok) throw new Error("status_failed");
  return res.json();
}

export function startGoogleConnectPopup() {
  const w = 500;
  const h = 650;
  const left = window.screenX + (window.innerWidth - w) / 2;
  const top = window.screenY + (window.innerHeight - h) / 2;
  const url = "/api/auth/google";
  const win = window.open(
    url,
    "google-connect",
    `width=${w},height=${h},left=${left},top=${top}`,
  );
  return win;
}

