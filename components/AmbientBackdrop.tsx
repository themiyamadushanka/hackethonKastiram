export function AmbientBackdrop() {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 -z-10 overflow-hidden bg-[#F5F5F7]"
    >
      <div className="absolute -left-24 -top-24 h-[34rem] w-[34rem] rounded-full bg-blue-200/30 blur-3xl" />
      <div className="absolute right-[-6rem] top-20 h-[30rem] w-[30rem] rounded-full bg-sky-100/40 blur-3xl" />
      <div className="absolute bottom-[-8rem] left-1/3 h-[28rem] w-[28rem] rounded-full bg-indigo-100/25 blur-3xl" />
    </div>
  );
}
