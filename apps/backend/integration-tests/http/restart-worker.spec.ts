import { reconcileFixtureSep } from "../../src/workflows/cart/reconcile-fixture-sep"
import { checkoutAdmissions } from "../../src/workflows/cart/admission"
import { startSepTestApp } from "../sep-app"

const id = process.env.SEP_RESTART_ATTEMPT_ID
const exercise = id ? it : it.skip

exercise("reloads the same attempt and processes the persisted follow-up in a fresh Medusa process", async () => {
  const app = await startSepTestApp()
  try {
    const admissions = checkoutAdmissions(app.container)
    const before = await admissions.retrieveCheckoutAdmission(id!)
    if (before.status === "verified") {
      const calls = await admissions.listSepGatewayCalls({ attempt_id: before.id })
      await reconcileFixtureSep(app.container, before.id, before.next_check_at!)
      expect(await admissions.retrieveCheckoutAdmission(before.id)).toMatchObject({
        status: "applied",
        order_id: expect.any(String),
        payment_session_id: expect.any(String),
        confirmation_call_id: before.confirmation_call_id,
        gateway_retry_count: before.gateway_retry_count,
        follow_up_due_at: before.follow_up_due_at,
        next_check_at: before.follow_up_due_at,
      })
      expect(await admissions.listSepGatewayCalls({ attempt_id: before.id })).toHaveLength(calls.length)
      return
    }
    expect(before.status).toBe("applied")
    expect(before.next_check_at).toEqual(before.follow_up_due_at)
    expect(before.follow_up_passed_at).toBeNull()
    const cp1Due = before.follow_up_due_at!
    await reconcileFixtureSep(app.container, before.id, new Date(cp1Due.getTime() - 1))
    expect((await admissions.retrieveCheckoutAdmission(before.id)).follow_up_passed_at).toBeNull()
    await reconcileFixtureSep(app.container, before.id, cp1Due)
    const afterCp1 = await admissions.retrieveCheckoutAdmission(before.id)
    expect(afterCp1.follow_up_passed_at).toBeNull()
    const cp2Due = afterCp1.next_check_at!
    expect(cp2Due.getTime() - before.verified_at!.getTime()).toBe(60 * 60_000)
    await reconcileFixtureSep(app.container, before.id, new Date(cp2Due.getTime() - 1))
    expect((await admissions.retrieveCheckoutAdmission(before.id)).follow_up_passed_at).toBeNull()
    await reconcileFixtureSep(app.container, before.id, cp2Due)
    expect(await admissions.retrieveCheckoutAdmission(before.id)).toMatchObject({
      id: before.id,
      gateway_transaction_id: before.gateway_transaction_id,
      payment_session_id: before.payment_session_id,
      verified_at: before.verified_at,
      follow_up_due_at: cp1Due,
      next_check_at: null,
    })
    expect((await admissions.retrieveCheckoutAdmission(before.id)).follow_up_passed_at).toBeTruthy()
  } finally {
    await app.shutdown()
  }
}, 30_000)
