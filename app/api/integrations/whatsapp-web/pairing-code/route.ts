import { NextRequest, NextResponse } from "next/server"

export async function GET(_req: NextRequest) {
  return NextResponse.json(
    {
      error:
        "Pairing code orqali ulanish olib tashlangan. QR kod orqali ulanish uchun /api/integrations/whatsapp-web/connect dan foydalaning.",
    },
    { status: 410 }
  )
}

export async function POST(_req: NextRequest) {
  return NextResponse.json(
    {
      error:
        "Pairing code orqali ulanish olib tashlangan. QR kod orqali ulanish uchun /api/integrations/whatsapp-web/connect dan foydalaning.",
    },
    { status: 410 }
  )
}
