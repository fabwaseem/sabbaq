export async function register() {
  const { resolveSessionSecret } = await import("@sabbaq/core");
  resolveSessionSecret(process.env);
}
