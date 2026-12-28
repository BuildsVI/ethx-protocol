import { Card, CardBody, CardHeader } from "@/components/Card";
import { Disclosure } from "@/components/Disclosure";

export default function GovernancePage() {
  return (
    <div className="max-w-[1240px] mx-auto px-6 pt-12 pb-section-y">
      <header className="mb-10">
        <div className="label mb-2">Governance</div>
        <h1 className="text-4xl md:text-5xl font-display font-medium text-ink-100 tracking-tight">
          Who can do what, and when.
        </h1>
        <p className="mt-3 text-ink-300 max-w-2xl">
          STRC on-chain uses role-scoped permissions, not a monolithic owner.
          Below is the live state for every privileged role and the on-chain
          timelocks attached to them.
        </p>
      </header>

      <div className="grid lg:grid-cols-2 gap-5 mb-10">
        <RoleCard
          role="Governor"
          who="Multisig (3-of-5 recommended)"
          scope="Adapter add/remove · perf fee · rebalance · strategic reserve proposals"
          timelock="48h on reserve actions; no timelock on adapter mgmt (intentional — emergency disable)"
        />
        <RoleCard
          role="Guardian"
          who="Multisig (2-of-3)"
          scope="emergencyRemoveLiquidity (only while LP window open) · pauseDistribution"
          timelock="Bounded by mustLockBy (immutable, ≤ 7 days from deploy)"
        />
        <RoleCard
          role="LiquidityManager owner"
          who="Deployer or governor"
          scope="seed, increase, collectFees, lockUntil, setFeeReceiver, setGuardian"
          timelock="None on operational; lockUntil is monotonic and irrevocable"
        />
        <RoleCard
          role="ETHX module configurer"
          who="Renounceable post-config"
          scope="Set module addresses (Treasury, NAVOracle, etc.) once"
          timelock="Renounce after all modules configured — verifies on-chain"
        />
      </div>

      <section className="mb-10" id="reserve">
        <h2 className="label mb-3">Strategic reserve · live proposals</h2>
        <Card>
          <CardBody>
            <div className="text-sm text-ink-300">
              <p>No queued proposals.</p>
              <p className="mt-2 text-ink-500 text-xs">
                When the governor queues a proposal, it appears here with the
                full payload (asset, recipient, amount, memo) and a 48h
                countdown to execute.
              </p>
            </div>
          </CardBody>
        </Card>
      </section>

      <section className="mb-10" id="multisig">
        <h2 className="label mb-3">Multisig addresses</h2>
        <Card>
          <CardBody className="space-y-3">
            <Addr label="Governor" addr="—" />
            <Addr label="Guardian" addr="—" />
            <Addr label="LP recovery receiver" addr="—" />
            <Addr label="Perf fee receiver"    addr="—" />
          </CardBody>
        </Card>
      </section>

      <Disclosure variant="info" title="Renounce policy">
        We do not renounce protocol governance. Treasury, Engine, PegController,
        NAVOracle, ETHXStaking and AaveV3Adapter all require ongoing parameter
        management (rebalancing, oracle updates, rate changes). Renouncing
        them would brick the protocol. The contracts we DO renounce after
        bootstrap: <strong>ETHX module wiring</strong> (post-config),{" "}
        <strong>LiquidityManager</strong> (post-lock).
      </Disclosure>
    </div>
  );
}

function RoleCard({
  role, who, scope, timelock,
}: { role: string; who: string; scope: string; timelock: string }) {
  return (
    <Card>
      <CardHeader eyebrow={role} title={who} />
      <CardBody className="pt-0 space-y-2 text-sm">
        <div>
          <div className="label mb-1">Scope</div>
          <p className="text-ink-300">{scope}</p>
        </div>
        <div className="pt-2">
          <div className="label mb-1">Timelock</div>
          <p className="text-ink-300">{timelock}</p>
        </div>
      </CardBody>
    </Card>
  );
}

function Addr({ label, addr }: { label: string; addr: string }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
      <span className="text-ink-400">{label}</span>
      <span className="font-mono text-ink-200 text-xs">{addr}</span>
    </div>
  );
}
