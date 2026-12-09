/*
  Warnings:

  - A unique constraint covering the columns `[mobile_number]` on the table `USER` will be added. If there are existing duplicate values, this will fail.

*/
-- AlterTable
ALTER TABLE "USER" ADD COLUMN     "mobile_number" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "USER_mobile_number_key" ON "USER"("mobile_number");
