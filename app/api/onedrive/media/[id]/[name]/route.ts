import { downloadUrl } from '@/lib/server/onedrive';

export const runtime = 'nodejs';
export const maxDuration = 15;

// Adresse stable d'un média Gennn Cut rangé dans OneDrive (dossier GENNN CUT) :
//   /api/onedrive/media/<id OneDrive>/<nom du fichier>
// Redirige vers un lien de téléchargement OneDrive temporaire : sans cookie, lecture
// par plages (avance rapide des vidéos) et CORS ouvert (ondes audio du web).
// Le nom de fichier ne sert qu'à donner une extension aux applis (Mac, iPad).
export async function GET(_req: Request, ctx: { params: Promise<{ id: string; name: string }> }) {
  const { id } = await ctx.params;
  try {
    const url = await downloadUrl(id);
    if (!url) return new Response('Média introuvable', { status: 404 });
    return new Response(null, {
      status: 302,
      headers: {
        Location: url,
        'Cache-Control': 'private, max-age=600',
        'Access-Control-Allow-Origin': '*',
      },
    });
  } catch (e) {
    return new Response((e as Error).message, { status: 502 });
  }
}
