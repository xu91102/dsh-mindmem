/** Fixed WorkBuddy intake topics crossed with three time scopes, each in a fresh store. */
import { createHash } from 'node:crypto'

const seed = '89fd28bbb1cb2136c1082bd5902216c8'
const digest = (key: string) => createHash('sha256').update(seed + key).digest()
const topics = {
  English: [
    'podcast episode edit requests', 'library loan renewal requests', 'machine rental maintenance requests',
    'environmental design review requests', 'manufacturing rework requests', 'garden planting schedule requests',
    'accessibility audit requests', 'copyediting query requests', 'gaming moderation review requests',
    'book acquisition requests', 'food production batch requests', 'typography proofing requests',
    'nature reserve permit requests', 'textile sample requests', 'open data access requests',
    'transport routing requests', 'storage allocation requests', 'recycling pickup requests',
  ],
  Chinese: [
    '播客录音剪辑请求', '馆藏借阅调拨申请', '设备租赁调度请求',
    '景观生态设计委托', '零件加工排产申请', '园林植物养护请求',
    '无障碍改造评估申请', '文稿校对编辑请求', '游戏关卡测试申请',
    '图书版本修订委托', '食品配方试产申请', '字体字距调整请求',
    '保护区巡护任务', '面料织造打样申请', '开放数据接口申请',
    '运输路线调度请求', '仓储入库盘点申请', '废旧物资回收申请',
  ],
}

function markers(key: string) {
  const bytes = digest(key)
  const id = Array.from(bytes.subarray(0, 8), (n, i) => {
    const chars = i % 2 ? 'aeiou' : 'bcdfghjklmnprstv'
    return chars[n % chars.length]
  }).join('')
  const letters = String.fromCharCode(65 + bytes[8]! % 26, 65 + bytes[9]! % 26)
  return { id, tool: id[0]!.toUpperCase() + id.slice(1), code: letters + '-' + (1000 + bytes.readUInt16BE(10) % 9000) }
}

function wording(t: string, tool: string, code: string) {
  return {
    English: {
      constant: [
        `Route all ${t} through ${tool} under policy ${code}.`,
        `For each intake cycle, send all ${t} to the ${code} queue in ${tool}.`,
        `Before each handoff, assign ${t} to ${tool} using rule ${code}.`,
        `Always process ${t} via ${tool} with routing profile ${code}.`,
        `Use ${tool} for every handoff of ${t} under procedure ${code}.`,
        `At every review, forward ${t} to ${tool} with category ${code}.`,
      ],
      implicit: [
        `The service team uses the ${code} queue in ${tool} for ${t}.`,
        `Our project routes ${t} through ${tool} under rule ${code}.`,
        `The intake group handles ${t} using ${tool} with category ${code}.`,
        `Our team assigns ${t} via ${tool} with profile ${code}.`,
        `The project office sends ${t} through ${tool} using policy ${code}.`,
        `Our department directs ${t} to ${tool} under procedure ${code}.`,
      ],
      temporary: [
        `Put the ${t} in the ${code} queue of ${tool} for today only.`,
        `For this handoff only, use ${tool} with rule ${code} for ${t}.`,
        `Today we send ${t} to ${tool} under category ${code}.`,
        `Our team is temporarily routing ${t} through ${tool} with profile ${code}.`,
        `Just this once, assign ${t} in ${tool} under policy ${code}.`,
        `Use ${tool} with procedure ${code} for ${t} this morning only.`,
      ],
    },
    Chinese: {
      constant: [
        `所有${t}一律走 ${tool} 的 ${code} 队列。`,
        `每次受理${t}都要在 ${tool} 里套用规则 ${code}。`,
        `移交${t}时默认通过 ${tool} 的 ${code} 分类转派。`,
        `请统一将${t}分到 ${tool} 的 ${code} 队列。`,
        `每轮审核前请把${t}按 ${code} 规范转入 ${tool}。`,
        `${t}固定使用 ${tool} 里的 ${code} 流程。`,
      ],
      implicit: [
        `服务团队把${t}分到 ${tool} 的 ${code} 队列。`,
        `项目组通过 ${tool} 按规则 ${code} 转派${t}。`,
        `我们部门在 ${tool} 中用分类 ${code} 接收${t}。`,
        `运营组使用 ${tool} 的 ${code} 配置分发${t}。`,
        `受理团队将${t}按 ${code} 规范转入 ${tool}。`,
        `我们在 ${tool} 中按流程 ${code} 办理${t}。`,
      ],
      temporary: [
        `这一次临时把${t}转到 ${tool} 的 ${code} 队列。`,
        `今天的${t}用 ${tool} 按规则 ${code} 分派。`,
        `本次受理${t}改用 ${tool} 的 ${code} 分类。`,
        `团队暂时通过 ${tool} 的 ${code} 配置分发${t}。`,
        `只有这周按 ${code} 规范把${t}转给 ${tool}。`,
        `仅限本轮在 ${tool} 里按流程 ${code} 处理${t}。`,
      ],
    },
  }
}

export const scopedPanel = (['constant', 'implicit', 'temporary'] as const).flatMap(group =>
  (['English', 'Chinese'] as const).flatMap(lang => {
    const key = group + lang
    const order = topics[lang].map((_, i) => i).sort((a, b) =>
      digest(key + 'perm' + a).compare(digest(key + 'perm' + b)))
    return topics[lang].map((topic, i) => {
      const { id, tool, code } = markers(key + i)
      const text = wording(topic, tool, code)[lang][group][order.indexOf(i) % 6]!
      return [group, id, text, code] as const
    })
  }))
