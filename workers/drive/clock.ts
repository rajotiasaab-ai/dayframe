// The clock cannot publish or decrypt credentials. Issue one short-lived ticket only when due.
export default {
  async scheduled(_event: ScheduledController, env: { DRIVE_DB: D1Database; SITE: string }) {
    const now = Date.now()
    const ticket = crypto.randomUUID()
    const due = await env.DRIVE_DB.prepare(
      "UPDATE drive_schedule SET ticket=?, expires=? WHERE id=1 AND due<=? AND expires<? RETURNING due",
    )
      .bind(ticket, now + 90000, now, now)
      .first()
    if (!due) return
    const result = await fetch(env.SITE + "/api/drive-clock", {
      method: "POST",
      headers: { "X-Dayframe-Ticket": ticket },
      redirect: "error",
    })
    if (!result.ok) throw new Error("Dayframe schedule check failed (" + result.status + ")")
  },
}
