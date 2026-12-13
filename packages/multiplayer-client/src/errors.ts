export class ClientError extends Error {
  constructor(readonly code: string, readonly status = 0) {
    super(code);
    this.name = 'ClientError';
  }
}

export function publicMessage(error: unknown): string {
  const code = error instanceof ClientError ? error.code : 'network-unavailable';
  return ({ 'invalid-server-address': 'Enter a valid local server address and port.', 'invalid-certificate-pin': 'The server certificate PIN is not valid.',
    'saved-server-identity-mismatch': 'This address now reports a different server identity. No saved credential was sent. Check with the operator; choose Enter another server only after confirming the replacement identity and certificate PIN.',
    'server-identity-mismatch': 'This server does not match the certificate identity you entered.', 'game-not-supported': 'This server does not offer this game.',
    'game-update-required': 'This map or game version needs a matching app and server update. Your saved matches have not been changed.',
    'server-update-required': 'This app and server use different network protocol versions. Update both the app and household server to the matching release before connecting. Your saved credentials and matches have not been changed.',
    'device-revoked': 'The operator revoked this device’s pairing. Choose the server again and ask for a fresh one-time pairing code.',
    'session-revoked': 'This session was revoked. Choose the server again; ask its operator for a fresh pairing code if needed.',
    'session-expired': 'This session expired and could not be renewed. Choose the server again to reconnect securely.', 'pairing-required': 'Enter the one-time pairing code shown by the server operator.',
    'authentication-required': 'This device is no longer paired at this address. Choose the server and ask its operator for a fresh pairing code.', 'invalid-pairing-code': 'That pairing code was not accepted.',
    'pairing-code-expired': 'That pairing code expired. On the host, choose Pair phone again, then scan the new QR code or enter its manual details.',
    'pairing-cleanup-unconfirmed': 'A previous approval could not be safely cleared from this device. No saved credential was sent. Ask the host operator to review this device and check device storage before pairing again.',
    'pairing-storage-unavailable': 'Safe device storage is unavailable in this app. Use an updated app before requesting host approval.',
    'pairing-approval-unavailable': 'This host needs an update for printed QR approval. Ask its operator for a fresh one-time pairing QR instead.',
    'invalid-pairing-request': 'This approval request expired or is no longer available. Ask the host before sending a new request.',
    'invalid-pairing-request-response': 'The host returned an unexpected approval response. The request was stopped; ask the host before trying again.',
    'pairing-request-not-approved': 'This device has not been approved yet. Compare the code on the host.',
    'pairing-request-completed': 'This approval request was already used. Its result is uncertain on this device; ask the host to review it before requesting approval again.',
    'invalid-pairing-name': 'Enter your name (up to 40 characters) and a device name (up to 64 characters).',
    'pairing-code-consumed': 'That pairing code has already linked a device. On the host, choose Pair phone again for a new QR code.',
    'origin-forbidden': 'This app origin is not allowed by the server.', 'rate-limited': 'Too many requests. Wait a moment and try again.',
    'invalid-room-code': 'That room code was not accepted. Check the code with the host.',
    'room-code-unavailable': 'The server could not allocate a room code. Please try creating the room again.',
    'room-code-expired': 'That room code has expired. Ask the host for a code for a new room.',
    'rematch-unavailable': 'The rematch is not available to watch yet. Refresh this game and try again after the players start it.',
    'room-capacity-reached': 'This room has reached its member limit. Ask the host to make space or share a different room code.',
    'room-not-joinable': 'This room is no longer open for players. Use Watch room for a running game.',
    'membership-mode-conflict': 'You already joined this room in a different role. Leave the room before joining in another role.',
    'viewer-read-only': 'You are watching this room. Only players can change the game.',
    'invalid-room-response': 'The server returned an unsafe room. It was not opened.',
    'invalid-match-response': 'The server returned an unsafe game position. This match was not opened.',
    'pending-command-storage-unavailable': 'Private recovery storage is unavailable. Nothing was sent. Free secure storage or restart the app, then try again.',
    'pending-command-storage-invalid': 'A saved network request could not be verified. Nothing will be repeated automatically. Reopen the match and review its server-confirmed position.',
    'pending-command-cleanup-unavailable': 'The server confirmed this request, but private recovery cleanup failed. Retry the same request after secure storage is available; do not make a different move yet.' } as Record<string, string>)[code]
    ?? 'The local server is unavailable. Check the server is running and both devices are on the same Wi-Fi or LAN, then retry. If its address changed, choose the saved server and update its address.';
}
