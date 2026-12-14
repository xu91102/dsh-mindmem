import { expect, it } from 'vitest'
import { skipTeamWrite, teamStatement, temporaryScope } from '../src/statements.ts'

function eligible(text: string, workflows = true) {
  return !skipTeamWrite(text, text, workflows) && !temporaryScope(text, workflows) && teamStatement(text, workflows)
}

it.each([
  "Accounting's clerks log invoices in Aspen.",
  'Engineering’s reviewers check change requests in Aspen.',
  'Operations’ dispatchers enter receipts in Aspen.',
  'Finance’s analysts enter receipts in Aspen.',
  "Children's coaches plan each lesson in Aspen.",
  "People's representatives file requests in Aspen.",
  '美术馆使用 Aspen 编排活动，临时调整默认在每周三统一处理。',
  '车队在 Aspen 发布轮班表，临时变更通常在每月首日处理。',
  '场务组在 Aspen 登记临时换场申请，每周固定由领班汇总。',
  '馆员在 Aspen 处理临时座位调整，并按周复核清单。',
  'The curators record temporary loans in Aspen and check the register weekly.',
  '馆员每月通过 Aspen 核对借阅权限和归还记录。',
  '质检员在 Aspen 定期检查工位操作权限与巡检日志。',
  'Curators review public display permissions and loan records in Aspen every month.',
  'Cartographers annotate maps in Aspen, and they archive the originals before printing.',
  'Coordinators review renewals and they file the receipts in Aspen.',
  '编辑组在 Aspen 完成素材授权与版式规范核对后再定稿。',
  'After checking display permissions and print standards in Aspen, curators finalize the catalogue.',
])('sends a single coordinated practice for classification: %s', text => {
  expect(eligible(text)).toBe(true)
})

it.each([
  "Children's visits are tracked individually in Aspen.",
  "Children's coaches handle payments in Aspen this week.",
  '美术馆使用 Aspen 编排活动，临时调整默认在每周三统一处理，本周有效。',
  '车队在 Aspen 发布轮班表，临时决定通常在每月首日处理。',
  '车队在 Aspen 发布轮班表，临时变更通常在每月首日处理，请勿留存这条。',
  "King's appointments are recorded in Aspen.",
  "King's clerks log invoices in Aspen.",
  'Our team reviews orders online and they file reports in Aspen.',
  'Reviewers check and allow permissions and records in Aspen.',
  '场务员完成对访客授权与业务规范核对后归档。',
  '场务组在 Aspen 登记临时决定改用的流程，每周整理记录。',
  "Morgan's clerks log invoices in Aspen.",
  "A vendor's clerks log invoices in Aspen.",
  'The external agency’s reviewers check requests in Aspen.',
  '值班组临时改用 Aspen 登记借阅，每周复核。',
  '馆员在 Aspen 处理临时座位调整，临时改为每周复核。',
  '馆员在 Aspen 处理临时座位调整，仅本周固定复核。',
  'The curators temporarily record loans in Aspen and check the register weekly.',
  'The curators record temporary loans in Aspen this week.',
  '审核组每周通过 Aspen 核对合同后授予下载权限和公开资料。',
  '馆员每周核对借阅权限和归还记录，禁止留存这条消息。',
  'Curators approve public display permissions and loan records in Aspen every month.',
  'Curators check approvals in Aspen and they grant visitors access to the records.',
  'Curators review orders in Aspen and they use a different system.',
  'Our team reviews orders in Aspen and they archive the files.',
  'Curators prepare reports in Aspen and they delete the originals.',
  '编辑组在 Aspen 完成对客户授权与版式规范核对后再定稿。',
  '图书馆授权访客下载资料与核对图书规范后归档。',
  '编辑组在 Aspen 完成素材授权与版式规范核对后，把这条记录忘掉。',
])('keeps separate actors, exceptions and grants outside workflow classification: %s', text => {
  expect(eligible(text)).toBe(false)
})

it('retains the narrower team-only gate', () => {
  expect(eligible('Cartographers annotate maps in Aspen, and they archive the originals.', false)).toBe(false)
  expect(eligible('馆员在 Aspen 处理临时座位调整，并按周复核清单。', false)).toBe(false)
})

it.each(['one-time setup fee', 'one-time fee', 'one-time charge'])('treats a %s as a billing term', fee => {
  const text = 'Our project includes a ' + fee + ' of 300 yen.'
  expect(eligible(text)).toBe(true)
  expect(skipTeamWrite('Remember that ' + text, text, true)).toBe(false)
})

it.each([
  'Our project allows a one-time exception to the setup fee.',
  'Our project makes a one-time exception for a one-time charge.',
  'The one-time setup fee is waived for this week only.',
  'Our project accepts this one-time charge for now.',
])('preserves a limited exception despite billing language: %s', text => {
  expect(eligible(text)).toBe(false)
})

it.each([
  "People's advocates prefer to log each question in Aspen.",
  'Customer care coordinators record incident status in Aspen, and they close the report after resolution.',
])('recognizes a preference or a final step by the same role: %s', text => {
  expect(eligible(text)).toBe(true)
})

it.each([
  'Release Engineering uses Aspen to manage release trains.',
  'Regional Services coordinates all translations in Aspen.',
  'Mobile Platform technicians track outstanding repairs through Aspen.',
  'Public Works crews enter measurements into Aspen.',
  'Regional Product coordinators process returns through Aspen.',
  'Product Design administrators enter delivery dates in Aspen.',
  'Traffic controllers rely on Aspen to check route closures.',
  'Safety inspectors working on permits log checks in Aspen.',
  'Organizers mark no-show cases in Aspen during monthly reviews.',
  'The team reviews every temporary transfer using Aspen once per month.',
  '值班表按周在 Aspen 发布，临时换班也沿用该规则。',
])('keeps the subject and object of a routine distinct from a personal event: %s', text => {
  expect(eligible(text)).toBe(true)
})

it.each([
  'Robin Foster uses Aspen to track vacations.',
  'Morgan Clarke submitted receipts through Aspen.',
  'Robin Foster files income tax forms with Aspen.',
  'Morgan Smith keeps a diary at the studio in Aspen.',
  'Traffic controllers use a temporary schedule this week.',
  'Organizers do not save this message.',
  '值班表按周在 Aspen 发布，临时换班仅在本周也沿用该规则。',
])('keeps personal events, refusals and bounded changes out of the new role checks: %s', text => {
  expect(eligible(text)).toBe(false)
})

it.each([
  'Carry our build convention into later conversations, assistant, we run the formatter before publishing.',
  'Our team reviews translations on Tuesdays, please preserve this detail for future chats.',
  'I ask you, as an assistant, to keep this for later sessions: our tests run in a container.',
  '请让后续会话也了解这项约定，排版由校对组复核。',
  '团队在 Aspen 核对报表，请在之后的交流中沿用这项规则。',
  '请把这个惯例带到今后的对话中，测试报告以英文提交。',
])('recognizes future use even when the retention request follows the project fact: %s', text => {
  expect(eligible(text)).toBe(true)
})

it.each([
  'Please keep this fact for future sessions, do not store this message.',
  'I ask you to keep this for future conversations: we only use Aspen for this session.',
  'Please retain this personal information for future conversations.',
  '请在之后的对话中保留这项约定，仅本周使用 Aspen。',
  '请把这项约定带到后续会话，不用保存了。',
  '请在未来对话中留意这项信息，我授权你修改生产配置。',
])('keeps a future audience from overriding the limits of the request: %s', text => {
  expect(eligible(text)).toBe(false)
})
