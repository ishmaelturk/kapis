const { createRequire } = require("node:module");

const requireFunctionsDependency = createRequire(
  require.resolve("../functions/package.json"),
);
const { deleteApp, initializeApp } =
  requireFunctionsDependency("firebase-admin/app");
const { getAuth } = requireFunctionsDependency("firebase-admin/auth");

function parseArguments(args) {
  const options = {};
  for (let index = 0; index < args.length; index += 2) {
    const option = args[index];
    const value = args[index + 1];
    if (!value || !["--project", "--uid"].includes(option)) {
      throw new Error(
        "Usage: node scripts/set-admin.js --project <project-id> --uid <user-id>",
      );
    }
    options[option] = value;
  }
  if (!options["--project"] || !options["--uid"]) {
    throw new Error(
      "Usage: node scripts/set-admin.js --project <project-id> --uid <user-id>",
    );
  }
  return { projectId: options["--project"], uid: options["--uid"] };
}

async function main() {
  const { projectId, uid } = parseArguments(process.argv.slice(2));
  const app = initializeApp({ projectId });
  try {
    const auth = getAuth(app);
    const user = await auth.getUser(uid);
    await auth.setCustomUserClaims(uid, {
      ...(user.customClaims ?? {}),
      admin: true,
    });
    console.log(`Set admin claim for ${uid} in ${projectId}.`);
  } finally {
    await deleteApp(app);
  }
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
