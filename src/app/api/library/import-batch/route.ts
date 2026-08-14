import { NextResponse } from "next/server";
import { requireAdminUserId } from "@/features/security/admin-guard";

export async function POST(request: Request) {
  const admin = await requireAdminUserId(request);
  if (!admin.ok) return admin.response;

  return NextResponse.json(
    {
      message:
        "Importação em lote desativada. Cadastre uma fonte licenciada e use a importação unitária revisada.",
      code: "BATCH_IMPORT_DISABLED",
    },
    { status: 410 },
  );
}
