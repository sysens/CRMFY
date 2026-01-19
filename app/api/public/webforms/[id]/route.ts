import { NextRequest, NextResponse } from "next/server"

import { prisma } from "@/lib/server/db"

export async function OPTIONS() {
  return new NextResponse(null, {
    status: 200,
    headers: {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type, Authorization",
    },
  })
}

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params

  const webform = await prisma.webform.findUnique({
    where: { id },
    select: {
      id: true,
      name: true,
      fieldsJson: true,
      enabled: true,
    },
  })

  if (!webform || !webform.enabled) {
    return NextResponse.json(
      { error: "Webform not found or disabled" },
      { 
        status: 404,
        headers: { "Access-Control-Allow-Origin": "*" }
      }
    )
  }

  return NextResponse.json(
    { webform },
    {
      headers: { "Access-Control-Allow-Origin": "*" }
    }
  )
}
