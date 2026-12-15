const {
  FieldPath,
  FieldValue,
  getFirestore,
} = require("firebase-admin/firestore");
const { initializeApp } = require("firebase-admin/app");

const pageSize = 150;
const args = process.argv.slice(2);
const projectIndex = args.indexOf("--project");
const projectId = projectIndex >= 0 ? args[projectIndex + 1] : null;
const apply = args.includes("--apply");

if (
  !projectId ||
  projectId.startsWith("--") ||
  args.some((arg) => !["--project", projectId, "--apply"].includes(arg))
) {
  console.error(
    "Usage: npm run migrate:listing-owners -- --project <project-id> [--apply]",
  );
  process.exit(2);
}

if (!apply) {
  console.log("Dry run only. Add --apply to migrate public listing owner IDs.");
}

async function main() {
  initializeApp({ projectId });
  const firestore = getFirestore();
  const listings = firestore.collection("listings");
  let cursor;
  let scanned = 0;
  let migrated = 0;

  while (true) {
    let query = listings.orderBy(FieldPath.documentId()).limit(pageSize);
    if (cursor) {
      query = query.startAfter(cursor);
    }
    const page = await query.get();
    if (page.empty) {
      break;
    }
    cursor = page.docs[page.docs.length - 1];
    scanned += page.size;

    const legacy = page.docs.filter((snapshot) =>
      Object.hasOwn(snapshot.data(), "donorId"),
    );
    if (legacy.length === 0) {
      continue;
    }

    const owners = await Promise.all(
      legacy.map((snapshot) =>
        snapshot.ref.collection("private").doc("owner").get(),
      ),
    );
    for (let index = 0; index < legacy.length; index += 1) {
      const donorId = legacy[index].data().donorId;
      const existingOwner = owners[index].data()?.donorId;
      if (typeof donorId !== "string" || donorId.trim() === "") {
        throw new Error("A legacy listing has an invalid owner record.");
      }
      if (existingOwner !== undefined && existingOwner !== donorId) {
        throw new Error("A private owner record conflicts with a listing.");
      }
    }

    migrated += legacy.length;
    if (!apply) {
      continue;
    }

    const batch = firestore.batch();
    for (const snapshot of legacy) {
      const data = snapshot.data();
      const donorId = data.donorId;
      batch.set(snapshot.ref.collection("private").doc("owner"), { donorId });
      batch.set(
        firestore
          .collection("users")
          .doc(donorId)
          .collection("private")
          .doc("listings")
          .collection("items")
          .doc(snapshot.id),
        { createdAt: data.createdAt ?? FieldValue.serverTimestamp() },
      );
      batch.update(snapshot.ref, { donorId: FieldValue.delete() });
    }
    await batch.commit();
  }

  console.log(
    `${apply ? "Migrated" : "Would migrate"} ${migrated} legacy listings; scanned ${scanned}.`,
  );
}

main().catch((error) => {
  console.error("Listing owner migration failed:", error.message);
  process.exitCode = 1;
});
