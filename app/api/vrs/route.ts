import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const invoiceNo = searchParams.get("invoiceNo");

    if (invoiceNo) {
      const invoice = await prisma.vrsInvoice.findUnique({
        where: { invoiceNo },
      });
      if (!invoice) {
        return NextResponse.json({ error: "VRS Invoice not found" }, { status: 404 });
      }
      return NextResponse.json(invoice);
    }

    const page = Math.max(1, parseInt(searchParams.get("page") || "1", 10) || 1);
    const limit = Math.min(500, Math.max(1, parseInt(searchParams.get("limit") || "200", 10) || 200));

    const invoices = await prisma.vrsInvoice.findMany({
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * limit,
      take: limit,
    });
    return NextResponse.json(invoices, {
      headers: { "X-Page": String(page), "X-Limit": String(limit) },
    });
  } catch (error) {
    console.error("Error fetching VRS invoices:", error);
    return NextResponse.json(
      { error: "Failed to fetch VRS invoices" },
      { status: 500 }
    );
  }
}
