export const config = {
  runtime: "edge",
};

import type { APIRoute } from "astro";

export const POST: APIRoute = async ({ request, locals }) => {
  const env = (locals as any).runtime?.env;
  const apiToken = env?.WEBFLOW_API_TOKEN;
  const collectionId = env?.WEBFLOW_COLLECTION_ID || "6a3d622bcb27643856622d34";

  if (!apiToken) {
    return new Response(JSON.stringify({ error: "Missing API token" }), {
      status: 500,
      headers: { "Content-Type": "application/json" },
    });
  }

  let body: any;
  try {
    body = await request.json();
  } catch {
    return new Response(JSON.stringify({ error: "Invalid JSON body" }), {
      status: 400,
      headers: { "Content-Type": "application/json" },
    });
  }

  const { name, email, phone, checkInDate, checkOutDate, guests, notes } = body;

  if (!name || !email || !checkInDate || !checkOutDate || !guests) {
    return new Response(JSON.stringify({ error: "Missing required fields" }), {
      status: 400,
      headers: { "Content-Type": "application/json" },
    });
  }

  // Generate a unique slug from name + timestamp
  const slug = `${name.toLowerCase().replace(/[^a-z0-9]/g, "-")}-${Date.now()}`;

  try {
    const response = await fetch(
      `https://api.webflow.com/v2/collections/${collectionId}/items/live`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiToken}`,
          "accept-version": "2.0.0",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          isArchived: false,
          isDraft: false,
          fieldData: {
            name,
            slug,
            "customer-email": email,
            "customer-phone": phone || "",
            "check-in-date": new Date(checkInDate).toISOString(),
            "check-out-date": new Date(checkOutDate).toISOString(),
            "number-of-guests": parseInt(guests, 10),
            "special-notes": notes || "",
            status: "confirmed",
          },
        }),
      }
    );

    if (!response.ok) {
      const error = await response.text();
      return new Response(JSON.stringify({ error }), {
        status: response.status,
        headers: { "Content-Type": "application/json" },
      });
    }

    const data = await response.json();
    return new Response(JSON.stringify({ success: true, booking: data }), {
      status: 201,
      headers: { "Content-Type": "application/json" },
    });
  } catch (err: any) {
    return new Response(JSON.stringify({ error: err.message }), {
      status: 500,
      headers: { "Content-Type": "application/json" },
    });
  }
};
