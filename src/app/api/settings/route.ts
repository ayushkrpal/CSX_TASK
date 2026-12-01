import { NextResponse } from "next/server";
import { SettingsUpdateSchema } from "@/lib/schemas";
import { assertSafePublicUrl } from "@/lib/security";
import { getSupabaseAdmin } from "@/lib/supabase";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const supabase = getSupabaseAdmin();
    const { data, error } = await supabase
      .from("app_settings")
      .select("outbound_webhook_url, updated_at")
      .eq("id", "default")
      .maybeSingle();

    if (error) throw new Error(error.message);

    return NextResponse.json({
      outbound_webhook_url: data?.outbound_webhook_url ?? null,
      updated_at: data?.updated_at ?? null,
    });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Failed to fetch settings";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function PUT(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const parsed = SettingsUpdateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid settings payload.", issues: parsed.error.issues },
      { status: 400 }
    );
  }

  const rawUrl = parsed.data.outbound_webhook_url;
  let validatedUrl: string | null = null;

  if (rawUrl && rawUrl.length > 0) {
    try {
      const safe = await assertSafePublicUrl(rawUrl);
      validatedUrl = safe.toString();
    } catch (err) {
      return NextResponse.json(
        {
          error:
            err instanceof Error
              ? err.message
              : "Invalid or unsafe webhook URL.",
        },
        { status: 400 }
      );
    }
  }

  try {
    const supabase = getSupabaseAdmin();
    const { data, error } = await supabase
      .from("app_settings")
      .upsert({
        id: "default",
        outbound_webhook_url: validatedUrl,
        updated_at: new Date().toISOString(),
      })
      .select("outbound_webhook_url, updated_at")
      .single();

    if (error) throw new Error(error.message);

    return NextResponse.json({
      outbound_webhook_url: data.outbound_webhook_url,
      updated_at: data.updated_at,
    });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Failed to save settings";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
