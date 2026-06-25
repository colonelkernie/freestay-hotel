export const config = {
  runtime: "edge",
};

import type { APIRoute } from "astro";

export const GET: APIRoute = async ({ locals }) => {
  const env = (locals as any).runtime?.env;
  const apiToken = env?.WEBFLOW_API_TOKEN;
  const collectionId = env?.WEBFLOW_COLLECTION_ID || "6a3d622bcb27643856622d34";

  if (!apiToken) {
    return new Response(JSON.stringify({ error: "Missing API token" }), {
      status: 500,
      headers: { "Content-Type": "application/json" },
    });
  }

  try {
    const response = await fetch(
      `https://api.webflow.com/v2/collections/${collectionId}/items?limit=100`,
      {
        headers: {
          Authorization: `Bearer ${apiToken}`,
          "accept-version": "2.0.0",
        },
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

    // Extract only the date fields needed for the calendar
    const bookings = (data.items || []).map((item: any) => ({
      id: item.id,
      checkInDate: item.fieldData?.["check-in-date"],
      checkOutDate: item.fieldData?.["check-out-date"],
      status: item.fieldData?.["status"],
    }));

    return new Response(JSON.stringify({ bookings }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  } catch (err: any) {
    return new Response(JSON.stringify({ error: err.message }), {
      status: 500,
      headers: { "Content-Type": "application/json" },
    });
  }
};
