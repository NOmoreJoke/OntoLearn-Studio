import type { JSX } from 'react'
import type { StudioStageId } from './V3StageStepper'
import type { StudioTrackId } from './V3TopBar'

interface V3OnboardingGuideProps {
  onStartTeaAtStage: (stageId: StudioStageId) => void
  onSelectTrack: (trackId: StudioTrackId) => void
}

const JOURNEY_STEPS: {
  stageId: StudioStageId
  badge: string
  title: string
  desc: string
}[] = [
  {
    stageId: 'stage-1-anatomy',
    badge: '第 1 步',
    title: '认清事物与连线',
    desc: '把表格每一列分成三类：唯一身份证、自身特征、连向另一件事物的线。',
  },
  {
    stageId: 'stage-2-rules-shacl',
    badge: '第 2 步',
    title: '拦错漏与自动贴标签',
    desc: '入库体检拦下负金额和缺门店错单，并用业务规则自动标出高流失客户。',
  },
  {
    stageId: 'stage-3-sparql',
    badge: '第 3 步',
    title: '顺藤摸瓜查真相',
    desc: '点一下高风险客诉，顺着订单、门店一路追查到具体负责店长。',
  },
  {
    stageId: 'stage-4-action',
    badge: '第 4 步',
    title: '先试算再安全办事',
    desc: '发放超时安抚券前先用沙盘对比两种方案，大额自动转店长审批。',
  },
  {
    stageId: 'stage-5-harness',
    badge: '第 5 步',
    title: '给 AI 装上四道安检门',
    desc: '用 5 个真实客服对话考验 AI，看四道门如何拦住编造概念与越权操作。',
  },
]

const ROUTE_CARDS: {
  id: StudioTrackId
  title: string
  badge: string
  badgeTone: 'accent' | 'info' | 'neutral'
  desc: string
  testId: string
}[] = [
  {
    id: 'tea-bootcamp',
    title: '新手带练 · 知味茶饮',
    badge: '推荐首站 · 4 张表',
    badgeTone: 'accent',
    desc: '围绕会员、门店、订单与客诉 4 张日常表格手把手练习，每一步都有提示和即时校验。',
    testId: 'onboarding-route-tea',
  },
  {
    id: 'jinshiyuan-exam',
    title: '独立实战 · 今世缘防窜货',
    badge: '进阶挑战 · 6 张表',
    badgeTone: 'info',
    desc: '学完茶饮带练后独立上手 6 张酒企表，追查跨城窜货路径与同设备刷分黑产。',
    testId: 'onboarding-route-exam',
  },
  {
    id: 'free-studio',
    title: '自由建表 · 导入 Excel',
    badge: '自带日常表格',
    badgeTone: 'neutral',
    desc: '上传你自己业务部门的表格文件，完成字段拆解并导出全套可交接的交付文件。',
    testId: 'onboarding-route-free',
  },
]

export function V3OnboardingGuide({
  onStartTeaAtStage,
  onSelectTrack,
}: V3OnboardingGuideProps): JSX.Element {
  return (
    <div className="v3-onboarding" data-testid="v3-onboarding-guide">
      <section className="v3-onboarding-hero">
        <div className="v3-onboarding-hero-copy">
          <span className="v3-onboarding-pill">给刚入职的业务同学 · 零代码入门第一课</span>
          <h1>不会写代码，也能看懂企业本体是怎么建起来的</h1>
          <p>
            平时你在 Excel
            里处理的订单号、会员姓名、门店编号，其实混着不同事物的身份证和关系线。跟着「知味茶饮」4
            张真实业务表，用 5 步亲手搭出一套既能顺藤摸瓜查真相、又能管住客服 AI
            不瞎干活的企业知识底座。
          </p>
        </div>

        <aside className="v3-onboarding-goals" aria-label="15分钟学习目标">
          <strong>接下来 15 分钟，你会亲手完成：</strong>
          <ol className="v3-onboarding-goal-list">
            <li>1. 拆解门店与订单宽表，分清身份证、特征与连线</li>
            <li>2. 拦住负金额、缺门店错单，自动标出待挽回客户</li>
            <li>3. 对比发券审批方案，给客服 AI 装上四道安检门</li>
          </ol>
        </aside>
      </section>

      <section className="v3-onboarding-contrast" aria-label="改造前后对比">
        <article className="v3-contrast-panel is-before">
          <h2>只靠 Excel 散表的 3 大头疼事</h2>
          <ul>
            <li>
              同名撞车分不清：两张表都写着「王敏」，一位是黑金会员 M-018，另一位是普通会员
              M-209，VLOOKUP 一合并就发错券。
            </li>
            <li>
              错单改名全失灵：收银系统把门店编号改名成新店铺代码，或录进实付 -18
              元和离职店长工号，人工对账半天找不到源头。
            </li>
            <li>
              AI 客服敢乱答应：顾客要求 999 元高额赔偿或胡编「超级VIP黑卡」，只靠几句提示词嘱咐 AI
              根本拦不住。
            </li>
          </ul>
        </article>

        <article className="v3-contrast-panel is-after">
          <h2>搭好本体后的清晰业务世界</h2>
          <ul>
            <li>
              唯一身份证不混单：会员、门店、店长、订单与客诉各归其位，两位「王敏」永远各自独立、绝不串账。
            </li>
            <li>
              自动体检与贴标签：脏数据入库前当场报错并定位到具体行，黑金严重超时客户自动打上「需优先挽回」标签。
            </li>
            <li>
              审批可控与 AI 守规：发券超过 30 元自动转店长审批，AI
              的越权指令和编造概念被四道确定性安检门 100% 拦下。
            </li>
          </ul>
        </article>
      </section>

      <section className="v3-onboarding-section">
        <h2 className="v3-onboarding-section-title">
          5 步学习路线图（每一步都只做一件看得懂的事）
        </h2>
        <div className="v3-onboarding-journey-grid">
          {JOURNEY_STEPS.map((item) => (
            <button
              key={item.stageId}
              type="button"
              className="v3-onboarding-step-card"
              data-testid={`onboarding-step-${item.stageId}`}
              onClick={() => onStartTeaAtStage(item.stageId)}
            >
              <span className="v3-onboarding-step-pill">{item.badge}</span>
              <strong>{item.title}</strong>
              <p>{item.desc}</p>
            </button>
          ))}
        </div>
      </section>

      <section className="v3-onboarding-section">
        <h2 className="v3-onboarding-section-title">三条实训路线，按需选择起步方式</h2>
        <div className="v3-onboarding-routes-grid">
          {ROUTE_CARDS.map((route) => (
            <button
              key={route.id}
              type="button"
              className="v3-onboarding-route-card"
              data-testid={route.testId}
              onClick={() => onSelectTrack(route.id)}
            >
              <div className="v3-onboarding-route-head">
                <strong>{route.title}</strong>
                <span className={`v3-route-badge is-${route.badgeTone}`}>{route.badge}</span>
              </div>
              <p>{route.desc}</p>
            </button>
          ))}
        </div>
      </section>

      <footer className="v3-onboarding-footer">
        <span className="v3-muted-text">
          全程无需安装软件或手写代码 · 随时可点右上角「新手词典」查大白话解释
        </span>
        <button
          type="button"
          className="v3-btn-primary"
          data-testid="v3-start-tea-btn"
          onClick={() => onStartTeaAtStage('stage-1-anatomy')}
        >
          从知味茶饮第 1 步开始手把手练习 →
        </button>
      </footer>
    </div>
  )
}
