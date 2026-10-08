export async function register() {
  const { resolveSessionSecret } = await import("@awwal/core");
  resolveSessionSecret(process.env);
}
