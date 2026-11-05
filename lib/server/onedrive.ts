// Médias Gennn Cut dans OneDrive (Microsoft Graph, côté serveur uniquement).
//
// Rangement : OneDrive/GENNN CUT/<nom du projet>/<fichier>.
// Les identifiants Graph (application, client_credentials) sont dans les variables
// d'environnement de Vercel : GRAPH_TENANT_ID, GRAPH_CLIENT_ID, GRAPH_CLIENT_SECRET, GRAPH_USER.
// Ils ne doivent jamais apparaître dans le code (dépôt public).


export const ROOT_FOLDER = 'GENNN CUT';
const GRAPH = 'https://graph.microsoft.com/v1.0';

let cachedToken: { value: string; expires: number } | null = null;

function env(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`Variable ${name} manquante côté serveur`);
  return v;
}

async function token(): Promise<string> {
  if (cachedToken && cachedToken.expires > Date.now() + 60_000) return cachedToken.value;
  const body = new URLSearchParams({
    client_id: env('GRAPH_CLIENT_ID'),
    client_secret: env('GRAPH_CLIENT_SECRET'),
    scope: 'https://graph.microsoft.com/.default',
    grant_type: 'client_credentials',
  });
  const res = await fetch(`https://login.microsoftonline.com/${env('GRAPH_TENANT_ID')}/oauth2/v2.0/token`, {
    method: 'POST',
    body,
  });
  if (!res.ok) throw new Error(`Jeton Microsoft refusé (HTTP ${res.status})`);
  const json = (await res.json()) as { access_token: string; expires_in: number };
  cachedToken = { value: json.access_token, expires: Date.now() + json.expires_in * 1000 };
  return json.access_token;
}

/** Appel Graph sur le OneDrive du compte (GRAPH_USER). */
async function graph<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(`${GRAPH}/users/${encodeURIComponent(env('GRAPH_USER'))}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${await token()}`,
      ...(init.body ? { 'Content-Type': 'application/json' } : {}),
      ...(init.headers || {}),
    },
    cache: 'no-store',
  });
  if (!res.ok) {
    let detail = '';
    try { detail = ((await res.json()) as { error?: { message?: string } }).error?.message ?? ''; } catch {}
    const err = new Error(`OneDrive : HTTP ${res.status} ${detail}`.trim()) as Error & { status?: number };
    err.status = res.status;
    throw err;
  }
  return (res.status === 204 ? null : await res.json()) as T;
}

/** Nom de dossier/fichier accepté par OneDrive (caractères interdits remplacés). */
export function safeName(name: string, fallback = 'Sans titre'): string {
  const s = name
    .replace(/["*:<>?/\\|#%]/g, '_')
    .replace(/[\u0000-\u001f]/g, '')
    .trim()
    .replace(/[. ]+$/, '');
  return (s || fallback).slice(0, 120);
}

function drivePath(path: string): string {
  return path.split('/').map(encodeURIComponent).join('/');
}

/** Crée le dossier (et ses parents) s'il n'existe pas. */
export async function ensureFolder(path: string): Promise<void> {
  const parts = path.split('/').filter(Boolean);
  let current = '';
  for (const part of parts) {
    const next = current ? `${current}/${part}` : part;
    try {
      await graph(`/drive/root:/${drivePath(next)}?$select=id`);
    } catch (e) {
      if ((e as { status?: number }).status !== 404) throw e;
      const parent = current ? `/drive/root:/${drivePath(current)}:/children` : '/drive/root/children';
      try {
        await graph(parent, {
          method: 'POST',
          body: JSON.stringify({ name: part, folder: {}, '@microsoft.graph.conflictBehavior': 'fail' }),
        });
      } catch (err) {
        // Créé entre-temps par une autre requête : c'est bon.
        if ((err as { status?: number }).status !== 409) throw err;
      }
    }
    current = next;
  }
}

/** Dossier OneDrive d'un projet Gennn Cut. */
export function projectFolder(projectName: string): string {
  return `${ROOT_FOLDER}/${safeName(projectName)}`;
}

/**
 * Session d'envoi : l'appli envoie ensuite le fichier directement à OneDrive,
 * par morceaux, sans jeton (l'adresse renvoyée est pré-autorisée, valable quelques heures).
 */
export async function createUploadSession(folder: string, fileName: string): Promise<string> {
  await ensureFolder(folder);
  const path = `${folder}/${safeName(fileName, 'media')}`;
  const res = await graph<{ uploadUrl: string }>(`/drive/root:/${drivePath(path)}:/createUploadSession`, {
    method: 'POST',
    body: JSON.stringify({ item: { '@microsoft.graph.conflictBehavior': 'rename' } }),
  });
  return res.uploadUrl;
}

type Item = {
  id: string;
  name: string;
  parentReference?: { path?: string };
  file?: { mimeType?: string };
  '@microsoft.graph.downloadUrl'?: string;
};

// Petit cache mémoire : un lien de téléchargement OneDrive reste valable environ une heure.
const downloadCache = new Map<string, { url: string; expires: number }>();

/**
 * Lien de téléchargement temporaire (sans cookie, lecture par plages, CORS ouvert)
 * d'un fichier du dossier GENNN CUT. null si l'élément n'existe pas ou est rangé ailleurs.
 */
export async function downloadUrl(itemId: string): Promise<string | null> {
  const hit = downloadCache.get(itemId);
  if (hit && hit.expires > Date.now()) return hit.url;
  let item: Item;
  try {
    item = await graph<Item>(`/drive/items/${encodeURIComponent(itemId)}`);
  } catch (e) {
    if ((e as { status?: number }).status === 404 || (e as { status?: number }).status === 400) return null;
    throw e;
  }
  const parent = decodeURIComponent(item.parentReference?.path ?? '');
  if (!parent.startsWith(`/drive/root:/${ROOT_FOLDER}`) || !item['@microsoft.graph.downloadUrl']) return null;
  const url = item['@microsoft.graph.downloadUrl'];
  downloadCache.set(itemId, { url, expires: Date.now() + 40 * 60_000 });
  if (downloadCache.size > 2000) downloadCache.clear();
  return url;
}
