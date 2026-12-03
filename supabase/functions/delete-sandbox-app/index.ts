import { serve } from "https://deno.land/std@0.190.0/http/server.ts";

const ALLOWED_ORIGINS = ["https://pmcmalec.vercel.app", "http://localhost:8080"];
const REPO = "pmcmal/pmc-pages";

function corsHeadersFor(req: Request) {
  const origin = req.headers.get("origin") || "";
  const allowOrigin = ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0];
  return {
    'Access-Control-Allow-Origin': allowOrigin,
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  };
}

function getJwtRole(authHeader: string | null): string | null {
  if (!authHeader) return null;
  const token = authHeader.replace(/^Bearer\s+/i, "");
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  try {
    const base64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const padded = base64 + "=".repeat((4 - (base64.length % 4)) % 4);
    const decoded = JSON.parse(atob(padded));
    return decoded.role ?? null;
  } catch {
    return null;
  }
}

function fromBase64(b64: string): string {
  const binary = atob(b64.replace(/\n/g, ""));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}

function escapeForRegex(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function removeSandboxAppEntry(source: string, key: string): string {
  const objectRegex = /\{\s*\n\s*key:\s*"([^"]+)"[\s\S]*?\n\s*\},/g;
  let found = false;
  let result = source.replace(objectRegex, (block, blockKey) => {
    if (blockKey === key) {
      found = true;
      return "";
    }
    return block;
  });
  if (!found) throw new Error(`Nie znaleziono "${key}" w sandbox-apps.ts`);
  result = result.replace(/\n[ \t]*\n(\s*\{|\s*\];)/g, "\n$1");
  return result;
}

async function getFile(githubHeaders: Record<string, string>, path: string) {
  const res = await fetch(`https://api.github.com/repos/${REPO}/contents/${path}`, { headers: githubHeaders });
  if (!res.ok) throw new Error(`Nie udalo sie pobrac ${path} z GitHuba (${res.status})`);
  const data = await res.json();
  return { content: fromBase64(data.content), sha: data.sha as string };
}

async function githubPost(githubHeaders: Record<string, string>, endpoint: string, body: unknown, method = "POST") {
  const res = await fetch(`https://api.github.com/repos/${REPO}/${endpoint}`, {
    method,
    headers: githubHeaders,
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const errorData = await res.json().catch(() => ({}));
    throw new Error(`GitHub API blad (${endpoint}): ${res.status} - ${JSON.stringify(errorData)}`);
  }
  return await res.json();
}

async function commitFiles(
  githubHeaders: Record<string, string>,
  files: { path: string; content: string }[],
  message: string,
) {
  const branch = "heads/main";

  const ref = await (await fetch(`https://api.github.com/repos/${REPO}/git/ref/${branch}`, {
    headers: githubHeaders,
  })).json();
  const baseCommitSha = ref?.object?.sha;
  if (!baseCommitSha) throw new Error("Nie udalo sie odczytac biezacego commita z GitHuba");

  const baseCommit = await (await fetch(`https://api.github.com/repos/${REPO}/git/commits/${baseCommitSha}`, {
    headers: githubHeaders,
  })).json();
  const baseTreeSha = baseCommit?.tree?.sha;
  if (!baseTreeSha) throw new Error("Nie udalo sie odczytac drzewa bazowego");

  const tree = await githubPost(githubHeaders, "git/trees", {
    base_tree: baseTreeSha,
    tree: files.map((file) => ({ path: file.path, mode: "100644", type: "blob", content: file.content })),
  });

  const commit = await githubPost(githubHeaders, "git/commits", {
    message,
    tree: tree.sha,
    parents: [baseCommitSha],
  });

  await githubPost(githubHeaders, `git/refs/${branch}`, { sha: commit.sha }, "PATCH");
}

interface DeleteBody {
  key: string;
  title: string;
}

serve(async (req) => {
  const corsHeaders = corsHeadersFor(req);
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  const role = getJwtRole(req.headers.get("Authorization"));
  if (role !== "authenticated") {
    return new Response(JSON.stringify({ error: "Unauthorized" }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
      status: 401,
    });
  }

  try {
    const body = (await req.json()) as Partial<DeleteBody>;
    if (!body.key || !/^[a-z0-9-]+$/.test(body.key)) {
      return new Response(JSON.stringify({ error: "key musi byc kluczem z sandbox-apps.ts" }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
        status: 400,
      });
    }

    const githubToken = Deno.env.get("GITHUB_PAT");
    if (!githubToken) throw new Error("GITHUB_PAT is not set in environment variables.");
    const githubHeaders = {
      Authorization: `Bearer ${githubToken}`,
      Accept: "application/vnd.github+json",
      "Content-Type": "application/json",
    };

    const sandboxPath = "src/lib/sandbox-apps.ts";
    const sandboxFile = await getFile(githubHeaders, sandboxPath);
    const newSandbox = removeSandboxAppEntry(sandboxFile.content, body.key);

    await commitFiles(
      githubHeaders,
      [{ path: sandboxPath, content: newSandbox }],
      `Usun "${body.title ?? body.key}" z piaskownicy`,
    );

    return new Response(JSON.stringify({ success: true }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
      status: 200,
    });
  } catch (error) {
    console.error("Error deleting sandbox app:", error);
    return new Response(JSON.stringify({ error: error instanceof Error ? error.message : String(error) }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
      status: 500,
    });
  }
});
