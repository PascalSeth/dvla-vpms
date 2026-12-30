import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const branchId = searchParams.get("branchId");

    const whereBranch = branchId && branchId !== "ALL" ? { branchId } : {};

    const now = new Date();
    const thirtyDaysAgo = new Date(now);
    thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);

    // 1. Core aggregate counts via SQL GROUP BY & bounded 30-day window (no full-table load)
    const [
      statusGroups,
      classificationGroups,
      totalBranches,
      totalRegions,
      totalUsers,
      totalReservations,
      totalInvoices,
      last30DaysBookings,
      recentBookings,
      samplePlates,
      allBranches,
      allRegions,
    ] = await Promise.all([
      prisma.booking.groupBy({
        by: ["status"],
        where: whereBranch,
        _count: { _all: true },
      }),
      prisma.booking.groupBy({
        by: ["classification"],
        where: whereBranch,
        _count: { _all: true },
      }),
      prisma.branch.count(),
      prisma.region.count(),
      prisma.user.count(),
      prisma.reservation.count({ where: whereBranch }),
      prisma.vrsInvoice.count({ where: whereBranch }),
      // Only timestamps & status from the last 30 days for trajectory charts
      prisma.booking.findMany({
        where: { ...whereBranch, createdAt: { gte: thirtyDaysAgo } },
        select: { createdAt: true, status: true },
      }),
      // Only the 15 most recent bookings for the dashboard table
      prisma.booking.findMany({
        where: whereBranch,
        orderBy: { createdAt: "desc" },
        take: 15,
        include: {
          branch: { include: { region: true } },
          vrsInvoice: true,
          reviewedBy: { select: { name: true } },
        },
      }),
      // Recent bookings with plates to pick representative sample plates per classification
      prisma.booking.findMany({
        where: { ...whereBranch, plate: { not: null } },
        orderBy: { createdAt: "desc" },
        take: 100,
        select: { plate: true, classification: true },
      }),
      // Branches with booking counts
      prisma.branch.findMany({
        include: {
          region: true,
          _count: {
            select: { bookings: true, users: true, pickupRegistrations: true },
          },
        },
        orderBy: { name: "asc" },
      }),
      // Regions with branches and booking totals
      prisma.region.findMany({
        include: {
          branches: {
            include: {
              _count: { select: { bookings: true } },
            },
          },
        },
        orderBy: { name: "asc" },
      }),
    ]);

    const statusCountMap = new Map<string, number>();
    let totalBookings = 0;
    for (const g of statusGroups) {
      statusCountMap.set(g.status, g._count._all);
      totalBookings += g._count._all;
    }
    const approvedBookings = statusCountMap.get("APPROVED") || 0;
    const pendingBookings = statusCountMap.get("PENDING") || 0;
    const pickedBookings = statusCountMap.get("PICKED") || 0;
    const rejectedBookings = statusCountMap.get("REJECTED") || 0;

    const safeTotal = totalBookings || 1;
    const approvedPct = Math.round((approvedBookings / safeTotal) * 100);
    const pendingPct = Math.round((pendingBookings / safeTotal) * 100);
    const pickedPct = Math.round((pickedBookings / safeTotal) * 100);
    const rejectedPct = Math.round((rejectedBookings / safeTotal) * 100);

    // 2. Real classification breakdown from SQL GROUP BY + sample plates
    let privCount = 0;
    let commCount = 0;
    let govCount = 0;
    let evCount = 0;

    for (const g of classificationGroups) {
      const cls = (g.classification || "").toUpperCase();
      const cnt = g._count._all;
      if (cls.includes("COMMERCIAL")) commCount += cnt;
      else if (cls.includes("GOV")) govCount += cnt;
      else if (cls.includes("ELEC")) evCount += cnt;
      else privCount += cnt;
    }

    const classifications = {
      private: {
        count: privCount,
        pct: Math.round((privCount / safeTotal) * 100),
        samplePlate:
          samplePlates.find(
            (b) =>
              (b.classification || "").toUpperCase() === "PRIVATE" ||
              (!b.classification?.toUpperCase().includes("COMMERCIAL") &&
                !b.classification?.toUpperCase().includes("GOV") &&
                !b.classification?.toUpperCase().includes("ELEC"))
          )?.plate || null,
      },
      commercial: {
        count: commCount,
        pct: Math.round((commCount / safeTotal) * 100),
        samplePlate:
          samplePlates.find((b) => (b.classification || "").toUpperCase().includes("COMMERCIAL"))?.plate || null,
      },
      government: {
        count: govCount,
        pct: Math.round((govCount / safeTotal) * 100),
        samplePlate:
          samplePlates.find(
            (b) => (b.classification || "").toUpperCase().includes("GOV") || (b.plate || "").startsWith("GV")
          )?.plate || null,
      },
      electric: {
        count: evCount,
        pct: Math.round((evCount / safeTotal) * 100),
        samplePlate:
          samplePlates.find(
            (b) => (b.classification || "").toUpperCase().includes("ELEC") || (b.plate || "").startsWith("EV")
          )?.plate || null,
      },
    };

    // 3. Time Series & Trajectory from 30-day window
    const toDateKey = (d: Date) => d.toISOString().slice(0, 10);

    // Pre-bucket last30DaysBookings in O(N) instead of filtering per day
    const dayBucket = new Map<string, { count: number; approved: number; pending: number }>();
    for (const b of last30DaysBookings) {
      const key = toDateKey(new Date(b.createdAt));
      const entry = dayBucket.get(key) || { count: 0, approved: 0, pending: 0 };
      entry.count++;
      if (b.status === "APPROVED") entry.approved++;
      else if (b.status === "PENDING") entry.pending++;
      dayBucket.set(key, entry);
    }

    // Build 7-day buckets
    const days7 = [];
    for (let i = 6; i >= 0; i--) {
      const d = new Date(now);
      d.setDate(d.getDate() - i);
      const key = toDateKey(d);
      const dayLabel = d.toLocaleDateString("en-GB", { weekday: "short" }).toUpperCase();
      const fullLabel = d.toLocaleDateString("en-GB", { day: "numeric", month: "short" });
      const stats = dayBucket.get(key) || { count: 0, approved: 0, pending: 0 };

      days7.push({
        date: key,
        dayLabel,
        fullLabel,
        count: stats.count,
        approved: stats.approved,
        pending: stats.pending,
      });
    }

    // Build 30-day buckets
    const days30 = [];
    for (let i = 29; i >= 0; i--) {
      const d = new Date(now);
      d.setDate(d.getDate() - i);
      const key = toDateKey(d);
      const dayLabel = d.toLocaleDateString("en-GB", { day: "numeric", month: "short" });
      const stats = dayBucket.get(key) || { count: 0, approved: 0, pending: 0 };

      days30.push({
        date: key,
        dayLabel,
        count: stats.count,
      });
    }

    // Velocity & Trajectory stats
    const totalIn7Days = days7.reduce((acc, d) => acc + d.count, 0);
    const dailyVelocity = parseFloat((totalIn7Days / 7).toFixed(1));
    
    // Peak day
    let peakDay = days7[0];
    for (const d of days7) {
      if (d.count >= peakDay.count) {
        peakDay = d;
      }
    }
    const peakDayLabel = peakDay.count > 0 ? `${peakDay.dayLabel} (${peakDay.count})` : "STEADY";

    // MoM Growth calculation (compare last 15 days vs previous 15 days)
    const midPoint = new Date(now);
    midPoint.setDate(midPoint.getDate() - 15);

    let recentHalf = 0;
    let priorHalf = 0;
    for (const b of last30DaysBookings) {
      if (new Date(b.createdAt) >= midPoint) recentHalf++;
      else priorHalf++;
    }
    
    let momGrowthPct = 0;
    if (priorHalf === 0) {
      momGrowthPct = recentHalf > 0 ? 100 : 0;
    } else {
      momGrowthPct = Math.round(((recentHalf - priorHalf) / priorHalf) * 100);
    }

    // Audit SLA (% of bookings reviewed or resolved)
    const resolvedCount = approvedBookings + rejectedBookings + pickedBookings;
    const auditSlaPct = totalBookings > 0 ? parseFloat(((resolvedCount / totalBookings) * 100).toFixed(1)) : 100.0;

    // 4. Real Regional Distribution from Database
    const regionalHubs = allRegions.map((region) => {
      const branchCount = region.branches.length;
      const bookingCount = region.branches.reduce(
        (sum, br) => sum + (br._count?.bookings || 0),
        0
      );
      const sharePct = totalBookings > 0 ? Math.round((bookingCount / totalBookings) * 100) : 0;
      const primaryBranch = region.branches[0]?.name || null;

      return {
        id: region.id,
        name: region.name,
        code: region.code,
        branchCount,
        bookingCount,
        sharePct,
        primaryBranchName: primaryBranch,
      };
    });

    // Sort regional hubs by booking count desc, then by branch count desc
    regionalHubs.sort((a, b) => b.bookingCount - a.bookingCount || b.branchCount - a.branchCount);

    // 5. Active Branches ranking
    const branchPerformance = allBranches.map((b) => ({
      id: b.id,
      name: b.name,
      code: b.code,
      type: b.type,
      regionName: b.region?.name || "Unassigned Region",
      bookingsCount: b._count?.bookings || 0,
      usersCount: b._count?.users || 0,
      pickupsCount: b._count?.pickupRegistrations || 0,
    }));
    branchPerformance.sort((a, b) => b.bookingsCount - a.bookingsCount);

    return NextResponse.json({
      summary: {
        totalBookings,
        approvedBookings,
        pendingBookings,
        pickedBookings,
        rejectedBookings,
        approvedPct,
        pendingPct,
        pickedPct,
        rejectedPct,
        totalBranches,
        totalRegions,
        totalUsers,
        totalReservations,
        totalInvoices,
        momGrowthPct,
        dailyVelocity,
        auditSlaPct,
        peakDayLabel,
      },
      classifications,
      trajectory: {
        days7,
        days30,
        dailyVelocity,
        auditSlaPct,
        peakDayLabel,
      },
      regionalHubs,
      branchPerformance,
      recentBookings,
    });
  } catch (error: any) {
    console.error("Dashboard stats error:", error);
    return NextResponse.json(
      { error: error.message || "Failed to load dashboard statistics" },
      { status: 500 }
    );
  }
}
