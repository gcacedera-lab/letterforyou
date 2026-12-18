import { getStore } from "@netlify/blobs";

export const config = { path: ["/api/letters", "/api/letters/*"] };

const PAPERS = ["blush", "lilac", "rose", "orchid", "night"];
const INKS = ["plum", "violet", "rose", "ivory"];
const FONTS = ["caveat", "script", "kalam", "type"];
const MAX_WALL = 60;

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });

const clean = (v, max) => String(v ?? "").trim().slice(0, max);

// Accept YouTube, Spotify or SoundCloud links; return a cleaned link or ""
function cleanMusic(raw) {
  const v = clean(raw, 300);
  if (!v) return "";
  const yt = v.match(/(?:youtu\.be\/|v=|\/embed\/|\/shorts\/)([\w-]{11})/);
  if (yt && /youtube\.com|youtu\.be/i.test(v)) return `https://www.youtube.com/watch?v=${yt[1]}`;
  const sp = v.match(/open\.spotify\.com\/(?:intl-[a-z]+\/)?(track|album|playlist|episode|show)\/([A-Za-z0-9]{10,30})/);
  if (sp) return `https://open.spotify.com/${sp[1]}/${sp[2]}`;
  const sc = v.match(/^https?:\/\/(?:www\.|m\.)?soundcloud\.com\/([\w-]+)\/([\w-]+)(?:\/([\w-]+))?/i);
  if (sc) return "https://soundcloud.com/" + sc.slice(1).filter(Boolean).join("/");
  return "";
}
const pick = (v, list) => (list.includes(v) ? v : list[0]);

export default async (req) => {
  const store = getStore("letters");
  const parts = new URL(req.url).pathname.split("/").filter(Boolean); // api, letters, slug?
  const slug = parts[2];

  try {
    // Read one letter by its link
    if (req.method === "GET" && slug) {
      if (!/^[a-z0-9]{6,20}$/.test(slug)) return json({ error: "not found" }, 404);
      const letter = await store.get("l-" + slug, { type: "json" });
      return letter ? json(letter) : json({ error: "not found" }, 404);
    }

    // Delete a letter (owner only, needs the ADMIN_KEY secret)
    if (req.method === "DELETE" && slug) {
      const key = Netlify.env.get("ADMIN_KEY");
      if (!key || req.headers.get("x-admin-key") !== key) return json({ error: "forbidden" }, 403);
      if (!/^[a-z0-9]{6,20}$/.test(slug)) return json({ error: "not found" }, 404);
      await store.delete("l-" + slug);
      const wall = (await store.get("wall-index", { type: "json" })) || [];
      await store.setJSON("wall-index", wall.filter((w) => w.slug !== slug));
      return json({ ok: true });
    }

    // Letter wall: newest public letters
    if (req.method === "GET") {
      const wall = (await store.get("wall-index", { type: "json" })) || [];
      return json(wall);
    }

    // Send a letter
    if (req.method === "POST") {
      const input = await req.json();
      const body = clean(input.body, 3000);
      if (!body) return json({ error: "Letter is empty" }, 400);

      const letter = {
        to_name: clean(input.to_name, 60),
        from_name: clean(input.from_name, 60),
        body,
        paper: pick(input.paper, PAPERS),
        ink: pick(input.ink, INKS),
        font: pick(input.font, FONTS),
        sticker: clean(input.sticker, 8),
        music_url: cleanMusic(input.music_url),
        music_title: clean(input.music_title, 120),
        music_itunes: /^\d{3,15}$/.test(String(input.music_itunes ?? "")) ? String(input.music_itunes) : "",
        is_public: input.is_public !== false,
        created_at: new Date().toISOString(),
      };

      const newSlug = crypto.randomUUID().replace(/-/g, "").slice(0, 10);
      await store.setJSON("l-" + newSlug, letter);

      if (letter.is_public) {
        const wall = (await store.get("wall-index", { type: "json" })) || [];
        wall.unshift({
          slug: newSlug,
          to_name: letter.to_name,
          body: letter.body.slice(0, 200),
          paper: letter.paper,
          ink: letter.ink,
          font: letter.font,
          sticker: letter.sticker,
        });
        await store.setJSON("wall-index", wall.slice(0, MAX_WALL));
      }
      return json({ slug: newSlug }, 201);
    }

    return json({ error: "Method not allowed" }, 405);
  } catch (e) {
    console.error(e);
    return json({ error: "Server error" }, 500);
  }
};
