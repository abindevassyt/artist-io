export class ApiRequestError extends Error {
  readonly status: number;
  readonly details: string[];

  constructor(status: number, message: string, details: string[] = []) {
    super(message);
    this.name = 'ApiRequestError';
    this.status = status;
    this.details = details;
  }
}

export async function apiRequest<T>(
  path: string,
  options: RequestInit & { accessToken?: string | null } = {},
): Promise<T> {
  const { accessToken, headers, ...rest } = options;

  const mergedHeaders = new Headers(headers);
  if (
    !mergedHeaders.has('Content-Type') &&
    rest.body !== undefined &&
    !(typeof FormData !== 'undefined' && rest.body instanceof FormData)
  ) {
    mergedHeaders.set('Content-Type', 'application/json');
  }
  if (accessToken) {
    mergedHeaders.set('Authorization', `Bearer ${accessToken}`);
  }

  const response = await fetch(path, {
    ...rest,
    headers: mergedHeaders,
    credentials: 'include',
  });

  const text = await response.text();
  let parsed: unknown = null;
  if (text) {
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = text;
    }
  }

  if (!response.ok) {
    const payload = (parsed && typeof parsed === 'object' ? parsed : {}) as {
      message?: string | string[];
      error?: string;
    };
    const messages = Array.isArray(payload.message)
      ? payload.message
      : payload.message
        ? [payload.message]
        : [payload.error ?? `Request failed with HTTP ${response.status}`];
    throw new ApiRequestError(response.status, messages[0] ?? 'Request failed', messages);
  }

  return parsed as T;
}

/** Downloads a protected binary file (e.g. PDF) using the bearer token and triggers a browser save. */
export async function downloadAuthorizedFile(
  path: string,
  accessToken: string,
  filename: string,
): Promise<void> {
  const response = await fetch(path, {
    headers: { Authorization: `Bearer ${accessToken}` },
    credentials: 'include',
  });
  if (!response.ok) {
    throw new Error(`Failed to download ${filename} (HTTP ${response.status})`);
  }
  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}
