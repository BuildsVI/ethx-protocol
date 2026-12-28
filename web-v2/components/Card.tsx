import { cn } from "@/lib/cn";

export function Card({
  className, children, hoverable = false,
}: { className?: string; children: React.ReactNode; hoverable?: boolean }) {
  return (
    <div className={cn("surface", hoverable && "surface-hover", className)}>
      {children}
    </div>
  );
}

export function CardBody({ className, children }: { className?: string; children: React.ReactNode }) {
  return <div className={cn("surface-padded", className)}>{children}</div>;
}

export function CardHeader({
  title, eyebrow, action,
}: { title: React.ReactNode; eyebrow?: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="flex items-end justify-between gap-4 px-card-x pt-card-y pb-3">
      <div>
        {eyebrow && <div className="label mb-1.5">{eyebrow}</div>}
        <h3 className="text-base font-medium text-ink-100">{title}</h3>
      </div>
      {action}
    </div>
  );
}
