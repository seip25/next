import { ThemeToggle } from "{{UI_IMPORT}}";

export const metadata = {
  title: "Autenticación",
  robots: { index: false, follow: false },
};

export default function AuthLayout({ children }) {
  return (
    <div className="min-h-dvh flex flex-col bg-surface-2/50">
      <div className="flex justify-end p-4">
        <ThemeToggle />
      </div>
      <main className="flex-1 flex items-center justify-center px-4 pb-12">
        <div className="w-full max-w-md">{children}</div>
      </main>
    </div>
  );
}
