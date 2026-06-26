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

  const headers = {
    Authorization: `Bearer ${apiToken}`,
    "accept-version": "2.0.0",
  };

  try {
    // Fetch the collection schema and items in parallel. The schema is needed to
    // resolve the "status" Option field, which the API returns as an option ID
    // (e.g. "41d6c88b...") rather than its name (e.g. "confirmed").
    const [schemaResponse, response] = await Promise.all([
      fetch(`https://api.webflow.com/v2/collections/${collectionId}`, { headers }),
      fetch(
        `https://api.webflow.com/v2/collections/${collectionId}/items?limit=100`,
        { headers }
      ),
    ]);

    if (!response.ok) {
      const error = await response.text();
      return new Response(JSON.stringify({ error }), {
        status: response.status,
        headers: { "Content-Type": "application/json" },
      });
    }

    // Build an option ID -> name map for the "status" field.
    const statusOptions: Record<string, string> = {};
    if (schemaResponse.ok) {
      const schema = await schemaResponse.json();
      const statusField = (schema.fields || []).find(
        (f: any) => f.slug === "status"
      );
      for (const opt of statusField?.validations?.options || []) {
        statusOptions[opt.id] = opt.name;
      }
    }

    const data = await response.json();

    // Extract only the date fields needed for the calendar, resolving the
    // status option ID to its name (falls back to the raw value if unmapped).
    const bookings = (data.items || []).map((item: any) => {
      const rawStatus = item.fieldData?.["status"];
      return {
        id: item.id,
        checkInDate: item.fieldData?.["check-in-date"],
        checkOutDate: item.fieldData?.["check-out-date"],
        status: statusOptions[rawStatus] || rawStatus,
      };
    });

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
