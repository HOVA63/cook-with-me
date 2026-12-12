interface ImageSearchResponse {
  results?: { image_url?: unknown }[];
}

export async function POST(request: Request) {
  let query: string;
  try {
    const body = (await request.json()) as { query?: unknown };
    if (typeof body.query !== "string") return Response.json({ url: null });
    query = body.query.trim().slice(0, 200);
  } catch {
    return Response.json({ url: null });
  }

  const apiKey = process.env.THESYS_API_KEY;
  if (!apiKey || !query) return Response.json({ url: null });

  try {
    const response = await fetch("https://api.thesys.dev/v1/search/images", {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ query: `${query} dish`, num_results: 3 }),
    });
    if (!response.ok) return Response.json({ url: null });

    const data = (await response.json()) as ImageSearchResponse;
    const imageUrl = data.results?.[0]?.image_url;
    if (typeof imageUrl !== "string") return Response.json({ url: null });

    const url = new URL(imageUrl);
    return Response.json({ url: url.protocol === "https:" ? url.href : null });
  } catch {
    return Response.json({ url: null });
  }
}
