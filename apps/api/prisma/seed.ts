import { PrismaClient } from "@prisma/client";
import { SEED_AGENTS, SEED_LISTINGS, SEED_MANAGER } from "@awwal/core";

const prisma = new PrismaClient();

async function main() {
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
      },
      create: agent,
    });
  }

  for (const listing of SEED_LISTINGS) {
    await prisma.listing.upsert({
      where: { ref: listing.ref },
      update: listing,
      create: listing,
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
