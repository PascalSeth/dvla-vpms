import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { ReservationStatus } from "@/app/generated/prisma/client";

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const branchId = searchParams.get("branchId") || searchParams.get("organizationId");
    const page = Math.max(1, parseInt(searchParams.get("page") || "1", 10) || 1);
    const limit = Math.min(500, Math.max(1, parseInt(searchParams.get("limit") || "200", 10) || 200));

    const reservations = await prisma.reservation.findMany({
      where: branchId ? { branchId } : undefined,
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * limit,
      take: limit,
      include: {
        branch: { select: { id: true, name: true, code: true } },
        createdBy: { select: { id: true, name: true, username: true, role: true } },
      },
    });
    return NextResponse.json(reservations, {
      headers: { "X-Page": String(page), "X-Limit": String(limit) },
    });
  } catch (error) {
    console.error("Error fetching reservations:", error);
    return NextResponse.json(
      { error: "Failed to fetch reservations" },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const actorId = body.createdById || body.userId || null;
    const targetBranchId = body.branchId || body.organizationId || null;

    const rawStatus = (body.status || "ACTIVE").toUpperCase();
    const status: ReservationStatus = Object.values(ReservationStatus).includes(rawStatus as ReservationStatus)
      ? (rawStatus as ReservationStatus)
      : ReservationStatus.ACTIVE;

    const type = body.type || "Single";
    const prefix = String(body.prefix || "").trim().toUpperCase();
    const year = String(body.year || "").trim();
    const platePattern = body.platePattern ? String(body.platePattern).trim().toUpperCase() : null;
    const rangeStart = body.rangeStart !== undefined && body.rangeStart !== null && body.rangeStart !== "" ? parseInt(body.rangeStart, 10) : null;
    const rangeEnd = body.rangeEnd !== undefined && body.rangeEnd !== null && body.rangeEnd !== "" ? parseInt(body.rangeEnd, 10) : null;

    if (type === "Range" && (rangeStart === null || rangeEnd === null || rangeStart > rangeEnd)) {
      return NextResponse.json(
        { error: "Range start must be less than or equal to range end." },
        { status: 400 }
      );
    }

    // Check for overlapping active reservations with the same prefix & year
    const existingActive = await prisma.reservation.findMany({
      where: {
        prefix,
        year,
        status: { not: ReservationStatus.EXPIRED },
      },
      select: { id: true, type: true, platePattern: true, rangeStart: true, rangeEnd: true, holder: true },
    });

    const extractNum = (pat?: string | null) => {
      if (!pat) return null;
      const m = pat.match(/(\d+)/);
      return m ? parseInt(m[1], 10) : null;
    };

    for (const ex of existingActive) {
      if (type === "Single") {
        const singleNum = extractNum(platePattern);
        if (ex.type === "Single" && ex.platePattern?.toUpperCase() === platePattern) {
          return NextResponse.json(
            { error: `Plate "${platePattern}" is already reserved for ${ex.holder}.` },
            { status: 409 }
          );
        }
        if (ex.type === "Range" && singleNum !== null && ex.rangeStart !== null && ex.rangeEnd !== null) {
          if (singleNum >= ex.rangeStart && singleNum <= ex.rangeEnd) {
            return NextResponse.json(
              { error: `Plate "${platePattern}" overlaps with range ${prefix} ${ex.rangeStart}-${ex.rangeEnd} reserved for ${ex.holder}.` },
              { status: 409 }
            );
          }
        }
      } else if (type === "Range" && rangeStart !== null && rangeEnd !== null) {
        if (ex.type === "Range" && ex.rangeStart !== null && ex.rangeEnd !== null) {
          if (rangeStart <= ex.rangeEnd && rangeEnd >= ex.rangeStart) {
            return NextResponse.json(
              { error: `Range ${prefix} ${rangeStart}-${rangeEnd} overlaps with existing block ${ex.rangeStart}-${ex.rangeEnd} (${ex.holder}).` },
              { status: 409 }
            );
          }
        }
        if (ex.type === "Single") {
          const exNum = extractNum(ex.platePattern);
          if (exNum !== null && exNum >= rangeStart && exNum <= rangeEnd) {
            return NextResponse.json(
              { error: `Range ${prefix} ${rangeStart}-${rangeEnd} overlaps with single plate "${ex.platePattern}" (${ex.holder}).` },
              { status: 409 }
            );
          }
        }
      }
    }

    const newReservation = await prisma.reservation.create({
      data: {
        type,
        platePattern,
        rangeStart,
        rangeEnd,
        prefix,
        year,
        holder: body.holder,
        holderPhone: body.holderPhone ? String(body.holderPhone).trim() : null,
        authRef: body.authRef,
        expiryDate: body.expiryDate,
        status,
        claimedCount: body.claimedCount ? parseInt(body.claimedCount, 10) : 0,
        totalCount: body.totalCount ? parseInt(body.totalCount, 10) : (type === "Range" && rangeStart !== null && rangeEnd !== null ? Math.max(1, rangeEnd - rangeStart + 1) : 1),
        branchId: targetBranchId,
        createdById: actorId,
      },
      include: {
        branch: { select: { id: true, name: true, code: true } },
        createdBy: { select: { id: true, name: true, username: true, role: true } },
      },
    });

    // Automatically record Audit Log
    const { recordAuditLog } = await import("@/lib/audit");
    const creatorName = newReservation.createdBy?.name || newReservation.createdBy?.username || body.adminUser || "Officer";
    
    let auditMsg = "";
    if (newReservation.type === "Range") {
      auditMsg = `${creatorName} reserved block sequence ${newReservation.prefix} ${newReservation.rangeStart}-${newReservation.rangeEnd} for ${newReservation.holder} (Ref: ${newReservation.authRef}, Exp: ${newReservation.expiryDate})`;
    } else {
      auditMsg = `${creatorName} reserved plate ${newReservation.platePattern || newReservation.prefix} for ${newReservation.holder} (Ref: ${newReservation.authRef}, Exp: ${newReservation.expiryDate})`;
    }

    await recordAuditLog({
      action: "RESERVATION_CREATED",
      entity: "Reservation",
      entityId: newReservation.id,
      details: {
        message: auditMsg,
        type: newReservation.type,
        holder: newReservation.holder,
        holderPhone: newReservation.holderPhone,
        authRef: newReservation.authRef,
        expiryDate: newReservation.expiryDate,
        prefix: newReservation.prefix,
        platePattern: newReservation.platePattern,
      },
      performedById: actorId,
      branchId: newReservation.branchId,
      request,
    });

    return NextResponse.json(newReservation, { status: 201 });
  } catch (error) {
    console.error("Error creating reservation:", error);
    return NextResponse.json(
      { error: "Failed to create reservation" },
      { status: 500 }
    );
  }
}

export async function PATCH(request: Request) {
  try {
    const body = await request.json();
    const { id, holder, holderPhone, authRef, expiryDate, status: rawStatus, performedById, userId } = body;

    if (!id) {
      return NextResponse.json({ error: "Missing reservation id" }, { status: 400 });
    }

    const updateData: any = {};
    if (holder !== undefined) updateData.holder = String(holder).trim();
    if (holderPhone !== undefined) updateData.holderPhone = holderPhone ? String(holderPhone).trim() : null;
    if (authRef !== undefined) updateData.authRef = String(authRef).trim();
    if (expiryDate !== undefined) updateData.expiryDate = String(expiryDate).trim();
    if (rawStatus !== undefined) {
      const upper = String(rawStatus).toUpperCase() as ReservationStatus;
      if (Object.values(ReservationStatus).includes(upper)) {
        updateData.status = upper;
      }
    }

    const updated = await prisma.reservation.update({
      where: { id },
      data: updateData,
      include: {
        branch: { select: { id: true, name: true, code: true } },
        createdBy: { select: { id: true, name: true, username: true, role: true } },
      },
    });

    const { recordAuditLog } = await import("@/lib/audit");
    await recordAuditLog({
      action: "RESERVATION_UPDATED",
      entity: "Reservation",
      entityId: updated.id,
      details: {
        message: `Updated reservation for ${updated.holder} (Ref: ${updated.authRef}, Status: ${updated.status}, Exp: ${updated.expiryDate})`,
        holder: updated.holder,
        holderPhone: updated.holderPhone,
        authRef: updated.authRef,
        status: updated.status,
        expiryDate: updated.expiryDate,
      },
      performedById: performedById || userId || null,
      branchId: updated.branchId,
      request,
    });

    return NextResponse.json(updated);
  } catch (error) {
    console.error("Error updating reservation:", error);
    return NextResponse.json(
      { error: "Failed to update reservation" },
      { status: 500 }
    );
  }
}

export async function DELETE(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const id = searchParams.get("id");
    const userId = searchParams.get("userId") || searchParams.get("performedById");

    if (!id) {
      return NextResponse.json({ error: "Missing id parameter" }, { status: 400 });
    }

    const existing = await prisma.reservation.findUnique({
      where: { id },
      include: { branch: true },
    });

    await prisma.reservation.delete({
      where: { id },
    });

    if (existing) {
      const { recordAuditLog } = await import("@/lib/audit");
      await recordAuditLog({
        action: "RESERVATION_CANCELLED",
        entity: "Reservation",
        entityId: id,
        details: {
          message: `Officer cancelled reservation for ${existing.holder} (${existing.prefix}, Ref: ${existing.authRef})`,
          holder: existing.holder,
          authRef: existing.authRef,
        },
        performedById: userId || null,
        branchId: existing.branchId,
        request,
      });
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("Error deleting reservation:", error);
    return NextResponse.json(
      { error: "Failed to delete reservation" },
      { status: 500 }
    );
  }
}
