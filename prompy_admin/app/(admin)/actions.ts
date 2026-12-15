"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";

import { endSession } from "@/lib/server/auth/flows";
import { getStaff } from "@/lib/server/auth/staff";

export async function signOutAction(): Promise<void> {
  const staff = await getStaff();
  if (staff) await endSession({ headers: await headers(), adminUserId: staff.adminUserId });
  redirect("/sign-in");
}
