import { NextResponse } from "next/server"

export async function POST() {
  return NextResponse.json({ error: "SleekFlow integration disabled" }, { status: 404 })
}
