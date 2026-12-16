import { ThemeToggle } from "{{UI_IMPORT}}";

export const metadata = {
  title: "Autenticación",
  robots: { index: false, follow: false },
};

export default function AuthLayout({ children }) {
  return (
    <div className="min-vh-100 d-flex flex-column">
      <div className="d-flex justify-content-end p-3">
        <ThemeToggle />
      </div>
      <main className="flex-grow-1 d-flex align-items-center justify-content-center px-3 pb-5">
        <div className="w-100" style={{ maxWidth: "26rem" }}>
          {children}
        </div>
      </main>
    </div>
  );
}
