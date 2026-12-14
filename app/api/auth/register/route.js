export function POST() {
  return Response.json({ message: "Workspace accounts are provisioned by an administrator." }, { status: 403 });
}
