import type { PublicProgram } from "./public-programs";

/** A program this visitor may open, and where its keys are. */
export interface OpenProgram { program: PublicProgram; keyringPath: string }

const read = async (path: string): Promise<PublicProgram | null> => {
  const res = await fetch(path, { credentials: "include" }).catch(() => null);
  if (!res?.ok) return null;
  const data = (await res.json().catch(() => null)) as PublicProgram | null;
  return data?.id ? data : null;
};

/** Public programs are open to everyone; a private one only to the researchers it invited and its own team (FR-1.5b, G-27). */
export async function openProgram(slug: string): Promise<OpenProgram | null> {
  const id = encodeURIComponent(slug);
  const open = await read(`/api/v1/public/programs/${id}`);
  if (open) return { program: open, keyringPath: `/api/v1/programs/${id}/pgp-key.asc` };
  const invited = await read(`/api/v1/hunter/programs/${id}`);
  return invited && { program: invited, keyringPath: `/api/v1/hunter/programs/${id}/keyring` };
}
