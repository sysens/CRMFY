import { NextResponse } from "next/server"

export async function GET() {
  return NextResponse.json({ error: "SleekFlow integration disabled" }, { status: 404 })
}
