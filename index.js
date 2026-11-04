// dsh-aiaa5032-paperloop —— DSH 工具插件最小模板。
// 用法见 README.md「使用步骤」；每一处「改这里」都要按你的插件修改。

import { defineTool } from '@deepseek-ai/dsh-tools'
import { CallId } from '@deepseek-ai/dsh-llm'

// 改这里：插件名。约定 = npm 包名（cordis.patch.yml 按这个名字引用）。
export const name = 'dsh-aiaa5032-paperloop'

// 硬依赖 tools 服务：未满足时本插件静默停在 PENDING（不报错）。
export const inject = ['tools']

export function apply(ctx) {
  // 注册工具：模型按 name + description + parameters 调用。
  ctx.tools.register(defineTool({
    // 改这里：工具名（snake_case，模型可见；勿撞内置/他包名，见 batch-check）。
    name: 'aiaa5032_paperloop',
    // 改这里：模型看到的工具说明。
    description:
      'Placeholder tool: greet a name. Replace this with your real tool.',
    // 改这里：参数 schema。注意用「属性级 required」（顶层 required 数组不兼容）。
    parameters: {
      who: {
        type: 'string',
        required: true, // 属性级 required（不是顶层 required 数组）
        description: 'Who to greet.',
      },
    },
    output: {
      // 改这里：输出规范 JSON schema。三个事实（见 README「schema DSL 三事实」）：
      //   1) 不用顶层 required 数组，用属性级 required: true；
      //   2) 可空字段用 oneOf: [{...}, { type: 'null' }]；
      //   3) additionalProperties: false 剔除多余字段。
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          greeting: { type: 'string', required: true, description: 'The greeting text.' },
          // 可空姿势示例：oneOf null（对应 clipboard 插件实测的写法）。
          note: {
            required: true,
            description: 'Optional extra note; null when absent.',
            oneOf: [{ type: 'string' }, { type: 'null' }],
          },
        },
      },
      // render：把规范 JSON 值转成模型可见内容块（不是规范值本身）。
      render: (_args, value) => [{ type: 'text', text: value.greeting }],
    },
    // execute：返回规范 JSON 值（output.schema 声明的），不是内容块；
    // args 已按 parameters 校验；异常/无效值会记为 isError。
    async execute(args) {
      // 改这里：你的真实逻辑。返回 output.schema 声明的对象形状。
      return { greeting: `hello, ${args.who}!`, note: null }
    },
  }))

  // mount 自检：走 ctx.tools.execute 真实管道
  // （tools/pre-execute → 守卫 → tools/execute → tools/post-execute → tools/result）。
  // CallId 来自 @deepseek-ai/dsh-llm，仅作调用关联标识（branded string）。
  ctx.tools.execute({
    callId: CallId('dsh-aiaa5032-paperloop-self-test'),
    // 改这里：与上面定义的 name 保持一致。
    name: 'aiaa5032_paperloop',
    arguments: { who: 'world' },
    signal: new AbortController().signal,
  }).then(
    (result) => {
      if (result.isError) {
        console.log(`[dsh-aiaa5032-paperloop] self-test FAIL: ${JSON.stringify(result.error)}`)
      } else {
        console.log(`[dsh-aiaa5032-paperloop] self-test ok: ${JSON.stringify(result.value)}`)
      }
    },
    (err) => {
      console.log(`[dsh-aiaa5032-paperloop] self-test threw: ${err && err.message ? err.message : err}`)
    },
  )
}
