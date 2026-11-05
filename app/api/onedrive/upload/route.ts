import { NextRequest } from 'next/server';
import { adminClient, userIdFrom } from '@/lib/server/auth';
import { createUploadSession, projectFolder } from '@/lib/server/onedrive';

export const runtime = 'nodejs';
export const maxDuration = 30;

// Ouvre une session d'envoi OneDrive pour un média d'un projet Gennn Cut.
// Corps : { projectId, fileName }. Réponse : { uploadUrl, folder }.
// Le fichier est ensuite envoyé par l'appli directement à uploadUrl (PUT par morceaux,
// en-tête Content-Range) ; la dernière réponse (201) donne l'id OneDrive du fichier.
export async function POST(req: NextRequest) {
  const userId = await userIdFrom(req);
  if (!userId) return Response.json({ error: 'Connexion requise' }, { status: 401 });

  let projectId = '';
  let fileName = '';
  try {
    const body = await req.json();
    projectId = String(body.projectId ?? '');
    fileName = String(body.fileName ?? '');
  } catch {
    return Response.json({ error: 'Body JSON invalide' }, { status: 400 });
  }
  if (!projectId || !fileName) return Response.json({ error: 'projectId et fileName requis' }, { status: 400 });

  // Le projet doit appartenir à l'utilisateur : son nom donne le dossier OneDrive.
  const { data: project, error } = await adminClient()
    .from('fullcrea_projects')
    .select('id, name, user_id')
    .eq('id', projectId)
    .maybeSingle();
  if (error) return Response.json({ error: error.message }, { status: 500 });
  if (!project || project.user_id !== userId) return Response.json({ error: 'Projet introuvable' }, { status: 404 });

  try {
    const folder = projectFolder(project.name || 'Sans titre');
    const uploadUrl = await createUploadSession(folder, fileName);
    return Response.json({ uploadUrl, folder });
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 502 });
  }
}
