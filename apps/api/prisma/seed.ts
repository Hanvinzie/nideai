import { AccountType, PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

const DEFAULT_DEV_USER_ID = "00000000-0000-4000-8000-000000000001";
const DEFAULT_DEV_ROOM_ID = "00000000-0000-4000-8000-000000000101";

async function main(): Promise<void> {
  const devUserId = process.env.DEV_DEFAULT_USER_ID?.trim() || DEFAULT_DEV_USER_ID;

  const user = await prisma.user.upsert({
    where: { id: devUserId },
    update: {
      displayName: "Dev User",
      accountType: AccountType.dev,
      isActive: true,
    },
    create: {
      id: devUserId,
      displayName: "Dev User",
      accountType: AccountType.dev,
      isActive: true,
    },
  });

  const existingRoom = await prisma.room.findFirst({
    where: { userId: user.id },
    orderBy: { createdAt: "asc" },
  });

  if (!existingRoom) {
    await prisma.room.create({
      data: {
        id: DEFAULT_DEV_ROOM_ID,
        userId: user.id,
        title: "Grup Tongkrongan",
      },
    });
  }
}

main()
  .catch((error: unknown) => {
    console.error("Failed to seed database:", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
