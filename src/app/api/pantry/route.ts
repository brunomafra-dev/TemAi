import { NextResponse } from "next/server";
import { consumeAuthRateLimit } from "@/features/security/auth-rate-limit";
import { rateLimitResponse, requireAuthUserId } from "@/features/security/auth-user";
import { serverEnv } from "@/lib/env-server";
import {
  InputValidationError,
  parseJsonObjectBody,
  readOptionalBoolean,
  readOptionalString,
  readRequiredString,
  validationErrorResponse,
} from "@/lib/input-validation";
import { getSupabaseServiceRoleClient } from "@/lib/supabase-admin";

type PantryPayload = Record<string, unknown>;

function readNullableNumber(payload: PantryPayload, key: string): number | null | undefined {
  const raw = payload[key];
  if (raw === undefined) return undefined;
  if (raw === null || raw === "") return null;
  const value = typeof raw === "number" ? raw : Number(raw);
  if (!Number.isFinite(value) || value < 0 || value > 999999) {
    throw new InputValidationError("Quantidade inválida.");
  }
  return Math.round(value * 100) / 100;
}

function readNullableDate(payload: PantryPayload): string | null | undefined {
  if (!("expiresAt" in payload)) return undefined;
  const value = payload.expiresAt;
  if (value === null || value === "") return null;
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new InputValidationError("Validade inválida.");
  }
  const parsed = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) {
    throw new InputValidationError("Validade inválida.");
  }
  return value;
}

async function authorize(request: Request): Promise<{ userId: string } | Response> {
  if (!serverEnv.pantryEnabled()) {
    return NextResponse.json({ message: "Despensa Inteligente ainda não está ativa." }, { status: 404 });
  }
  const userId = await requireAuthUserId(request);
  if (!userId) return NextResponse.json({ message: "Sessão obrigatória." }, { status: 401 });
  const rateLimit = await consumeAuthRateLimit({ route: "pantry", request, identifier: userId });
  if (!rateLimit.allowed) return rateLimitResponse(rateLimit.retryAfterSeconds);
  return { userId };
}

export async function GET(request: Request) {
  const auth = await authorize(request);
  if (auth instanceof Response) return auth;
  const supabase = getSupabaseServiceRoleClient();
  const { data, error } = await supabase
    .from("pantry_items")
    .select("id,name,quantity,unit,expires_at,in_stock,created_at,updated_at")
    .eq("user_id", auth.userId)
    .order("expires_at", { ascending: true, nullsFirst: false })
    .order("name", { ascending: true });
  if (error) return NextResponse.json({ message: "Não foi possível carregar a despensa." }, { status: 500 });
  return NextResponse.json({
    items: (data || []).map((item) => ({
      id: item.id,
      name: item.name,
      quantity: item.quantity === null ? null : Number(item.quantity),
      unit: item.unit,
      expiresAt: item.expires_at,
      inStock: item.in_stock,
      createdAt: item.created_at,
      updatedAt: item.updated_at,
    })),
  });
}

export async function POST(request: Request) {
  try {
    const auth = await authorize(request);
    if (auth instanceof Response) return auth;
    const payload = await parseJsonObjectBody(request, {
      maxBytes: 8 * 1024,
      allowedKeys: ["name", "quantity", "unit", "expiresAt", "inStock"],
    });
    const name = readRequiredString(payload, "name", {
      fieldName: "Ingrediente",
      minLength: 1,
      maxLength: 100,
    });
    const unit = readOptionalString(payload, "unit", { fieldName: "Unidade", maxLength: 30 }) || null;
    const quantity = readNullableNumber(payload, "quantity") ?? null;
    const expiresAt = readNullableDate(payload) ?? null;
    const inStock = readOptionalBoolean(payload, "inStock", true);
    const supabase = getSupabaseServiceRoleClient();
    const { data, error } = await supabase
      .from("pantry_items")
      .insert({ user_id: auth.userId, name, quantity, unit, expires_at: expiresAt, in_stock: inStock })
      .select("id,name,quantity,unit,expires_at,in_stock")
      .single();
    if (error) throw new Error("Não foi possível adicionar o ingrediente.");
    return NextResponse.json({
      item: {
        ...data,
        quantity: data.quantity === null ? null : Number(data.quantity),
        expiresAt: data.expires_at,
        inStock: data.in_stock,
      },
    });
  } catch (error) {
    const response = validationErrorResponse(error);
    if (response) return response;
    return NextResponse.json(
      { message: error instanceof Error ? error.message : "Falha ao adicionar." },
      { status: 500 },
    );
  }
}

export async function PATCH(request: Request) {
  try {
    const auth = await authorize(request);
    if (auth instanceof Response) return auth;
    const payload = await parseJsonObjectBody(request, {
      maxBytes: 8 * 1024,
      allowedKeys: ["id", "name", "quantity", "unit", "expiresAt", "inStock"],
    });
    const id = readRequiredString(payload, "id", {
      fieldName: "Item",
      minLength: 36,
      maxLength: 36,
      pattern: /^[0-9a-f-]{36}$/i,
    });
    const updates: Record<string, unknown> = {};
    if ("name" in payload)
      updates.name = readRequiredString(payload, "name", {
        fieldName: "Ingrediente",
        minLength: 1,
        maxLength: 100,
      });
    if ("quantity" in payload) updates.quantity = readNullableNumber(payload, "quantity");
    if ("unit" in payload)
      updates.unit = readOptionalString(payload, "unit", { fieldName: "Unidade", maxLength: 30 }) || null;
    if ("expiresAt" in payload) updates.expires_at = readNullableDate(payload);
    if ("inStock" in payload) updates.in_stock = readOptionalBoolean(payload, "inStock");
    if (!Object.keys(updates).length) throw new InputValidationError("Nenhuma alteração enviada.");
    const supabase = getSupabaseServiceRoleClient();
    const { error } = await supabase
      .from("pantry_items")
      .update(updates)
      .eq("id", id)
      .eq("user_id", auth.userId);
    if (error) throw new Error("Não foi possível atualizar o ingrediente.");
    return NextResponse.json({ ok: true });
  } catch (error) {
    const response = validationErrorResponse(error);
    if (response) return response;
    return NextResponse.json(
      { message: error instanceof Error ? error.message : "Falha ao atualizar." },
      { status: 500 },
    );
  }
}

export async function DELETE(request: Request) {
  try {
    const auth = await authorize(request);
    if (auth instanceof Response) return auth;
    const payload = await parseJsonObjectBody(request, { maxBytes: 2048, allowedKeys: ["id"] });
    const id = readRequiredString(payload, "id", {
      fieldName: "Item",
      minLength: 36,
      maxLength: 36,
      pattern: /^[0-9a-f-]{36}$/i,
    });
    const supabase = getSupabaseServiceRoleClient();
    const { error } = await supabase.from("pantry_items").delete().eq("id", id).eq("user_id", auth.userId);
    if (error) throw new Error("Não foi possível remover o ingrediente.");
    return NextResponse.json({ ok: true });
  } catch (error) {
    const response = validationErrorResponse(error);
    if (response) return response;
    return NextResponse.json(
      { message: error instanceof Error ? error.message : "Falha ao remover." },
      { status: 500 },
    );
  }
}
