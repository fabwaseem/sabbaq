import { Prisma, PrismaClient } from "@prisma/client";
import { DEMO_AREAS, DEMO_BUSINESS_HOURS, DEMO_SLOT_RULES, SEED_AGENTS, SEED_LISTINGS, SEED_MANAGER, demoSeedEnabled } from "@sabbaq/core";

const prisma = new PrismaClient();

async function main() {
  if (!demoSeedEnabled()) return;
  await prisma.settings.upsert({
    where: { id: 1 },
    update: {},
    create: {
      id: 1,
      brokerageName: "Meridian Properties",
      slaMinutes: 10,
      shadowMode: false,
      managerName: SEED_MANAGER.name,
      managerPhone: SEED_MANAGER.phone,
    },
  });

  await prisma.workspace.upsert({
    where: { id: "demo" },
    update: {},
    create: {
      id: "demo",
      slug: "demo",
      name: "Meridian Properties",
      brandName: "Meridian Properties",
      languages: ["en", "ar"],
      timezone: "Asia/Dubai",
      businessHours: DEMO_BUSINESS_HOURS as unknown as Prisma.InputJsonValue,
      slotRules: DEMO_SLOT_RULES as unknown as Prisma.InputJsonValue,
      managerName: SEED_MANAGER.name,
      managerPhone: SEED_MANAGER.phone,
      areas: DEMO_AREAS as unknown as Prisma.InputJsonValue,
      fixedDemoSlots: true,
      simulatorEnabled: true,
    },
  });

  for (const agent of SEED_AGENTS) {
    await prisma.agent.upsert({
      where: { id: agent.id },
      update: {
        name: agent.name,
        phone: agent.phone,
        languages: agent.languages,
        areas: agent.areas,
        active: agent.active,
        sortOrder: agent.sortOrder,
        gender: agent.gender ?? null,
        workspaceId: "demo",
      },
      create: { ...agent, workspaceId: "demo" },
    });
  }

  for (const listing of SEED_LISTINGS) {
    await prisma.listing.upsert({
      where: { workspaceId_ref: { workspaceId: "demo", ref: listing.ref } },
      update: { ...listing, workspaceId: "demo" },
      create: { ...listing, workspaceId: "demo" },
    });
  }
}

main()
  .then(() => prisma.$disconnect())
  .catch(async (error) => {
    console.error(error);
    await prisma.$disconnect();
    process.exit(1);
  });
