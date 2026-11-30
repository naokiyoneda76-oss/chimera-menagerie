import { FEED_TIMEOUT_MS } from '../constants.ts';

// GET a JSON document with an 8-second timeout (AbortController) covering the
// request and the body read. Throws on network error, timeout, non-2xx status
// or a non-JSON body.
export async function fetchJson(url: string): Promise<unknown> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FEED_TIMEOUT_MS);
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status} from ${new URL(url).host}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}
