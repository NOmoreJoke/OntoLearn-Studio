import { type OwlCharacteristicSpec } from './micro-lab-engine'

/** 10 OWL micro-experiments: 7 property characteristics + 3 groups / 4 core axioms (feature-spec §3). */
export const OWL_CHARACTERISTIC_SPECS: readonly OwlCharacteristicSpec[] = [
  {
    id: 'transitive',
    code: '01/10',
    title: '传递性（Transitive）',
    owlTerm: 'owl:TransitiveProperty',
    logicFormula: '∀x,y,z: P(x,y) ∧ P(y,z) ⇒ P(x,z)',
    businessUseCases: [
      { domain: '茶饮门店', example: '静安店 —位于→ 上海 —位于→ 华东区 ⇒ 静安店 ┄位于→ 华东区' },
      { domain: '合规条款', example: '条款A —引用→ 条款B —引用→ 条款C ⇒ 条款A ┄引用→ 条款C' },
    ],
    predictPrompt: '当只录入“静安店 位于 上海”和“上海 位于 华东区”，开启传递性后会发生什么？',
    predictOptions: [
      { id: 'a', text: '不会变化，必须手动再补一条“静安店 位于 华东区”' },
      { id: 'b', text: '自动派生出虚线直达边“静安店 ┄位于→ 华东区”' },
      { id: 'c', text: '引擎报错提示存在三跳环路' },
    ],
    correctOptionId: 'b',
    antiIntuitionTrap:
      '不可对“直属汇报（directReports）”标传递性，否则下属的下属都会变成你的直属；另外在 OWL 2 DL 中传递属性禁止同时叠加基数约束（如 maxCount）。',
    engineBoundaryNote:
      '生产引擎在 04 仅执行 RDFS 类/属性层级传递闭包与单阶段受控规则，不启用通用 owl:TransitiveProperty 多跳传递推理机。',
    initialEdges: [
      {
        id: 'trans-1',
        subjectId: 'store/S-01',
        subjectLabel: '静安店 #S-01',
        predicateId: 'locatedIn',
        predicateLabel: '位于',
        objectId: 'city/SH',
        objectLabel: '上海',
      },
      {
        id: 'trans-2',
        subjectId: 'city/SH',
        subjectLabel: '上海',
        predicateId: 'locatedIn',
        predicateLabel: '位于',
        objectId: 'region/EastChina',
        objectLabel: '华东区',
      },
    ],
  },
  {
    id: 'symmetric',
    code: '02/10',
    title: '对称性（Symmetric）',
    owlTerm: 'owl:SymmetricProperty',
    logicFormula: '∀x,y: P(x,y) ⇒ P(y,x)',
    businessUseCases: [
      { domain: '工业运维', example: '泵站A —物理相邻→ 泵站B ⇒ 泵站B ┄物理相邻→ 泵站A' },
      { domain: '医药安全', example: '药物X —相互作用→ 药物Y ⇒ 药物Y ┄相互作用→ 药物X' },
    ],
    predictPrompt: '只录入“泵站A 物理相邻 泵站B”并开启对称性，图谱会如何变化？',
    predictOptions: [
      { id: 'a', text: '自动补齐反向虚线边“泵站B ┄物理相邻→ 泵站A”' },
      { id: 'b', text: '报错提示缺少对称的另一半录入' },
      { id: 'c', text: '生成“泵站A owl:sameAs 泵站B”合并节点' },
    ],
    correctOptionId: 'a',
    antiIntuitionTrap:
      '区分有向关系：例如“企业投资（investsIn）”或“关注（follows）”绝不能标对称性，否则被投公司也反过来控股母公司。',
    engineBoundaryNote:
      '生产引擎不自动执行 owl:SymmetricProperty 双向闭包；业务需双向关系时建议显式建模或通过单阶段受控规则生成。',
    initialEdges: [
      {
        id: 'sym-1',
        subjectId: 'equipment/001',
        subjectLabel: '泵站A #001',
        predicateId: 'adjacentTo',
        predicateLabel: '物理相邻',
        objectId: 'equipment/002',
        objectLabel: '泵站B #002',
      },
    ],
  },
  {
    id: 'asymmetric',
    code: '03/10',
    title: '非对称性（Asymmetric）',
    owlTerm: 'owl:AsymmetricProperty',
    logicFormula: '∀x,y: P(x,y) ⇒ ¬P(y,x) （隐含非自反）',
    businessUseCases: [
      { domain: '法规演进', example: '条款D —取代→ 条款A（禁止条款A反过来取代条款D）' },
      { domain: '茶饮履约', example: '订单 #SO-101 —早于→ 客诉 #CP-301（时间先后不可逆）' },
    ],
    predictPrompt:
      '若“条款D 取代 条款A”已存在，又手动录入“条款A 取代 条款D”，开启非对称性后会怎样？',
    predictOptions: [
      { id: 'a', text: '静默忽略其中一条反向边' },
      { id: 'b', text: '触发红框逻辑矛盾告警 CONFLICT_ASYMMETRIC' },
      { id: 'c', text: '自动合并两条条款为同一条款' },
    ],
    correctOptionId: 'b',
    antiIntuitionTrap:
      '非对称是“严禁任何双向且必然非自反”；日常业务中“偶尔不双向但允许互相喜欢/协作”的普通有向边不是非对称性（non-symmetric ≠ asymmetric）。',
    engineBoundaryNote:
      '生产引擎不运行 OWL 不可满足性检查；如需拦截双向互指环路，可在 04 用 pySHACL 规则显式校验。',
    initialEdges: [
      {
        id: 'asym-1',
        subjectId: 'clause/D',
        subjectLabel: '条款D',
        predicateId: 'supersedes',
        predicateLabel: '取代',
        objectId: 'clause/A',
        objectLabel: '条款A',
      },
    ],
  },
  {
    id: 'reflexive',
    code: '04/10',
    title: '自反性（Reflexive）',
    owlTerm: 'owl:ReflexiveProperty',
    logicFormula: '∀x: P(x,x)',
    businessUseCases: [
      { domain: '设备固件', example: '固件v2 —兼容→ 固件v2（每个版本天然兼容自身）' },
      { domain: '区域归属', example: '静安店 —同大区→ 静安店' },
    ],
    predictPrompt: '对“兼容”关系开启全局自反性（owl:ReflexiveProperty），每个个体会出现什么？',
    predictOptions: [
      { id: 'a', text: '全图每个个体都自动长出一条指向自己的虚线自环边' },
      { id: 'b', text: '禁止任何节点指向自己' },
      { id: 'c', text: '只对新创建的节点生效' },
    ],
    correctOptionId: 'a',
    antiIntuitionTrap:
      '全局自反会对整个知识库所有个体（甚至无关节点）派生自环边，导致图谱噪音暴涨；工程中往往需用局部自反或领域规则限定范围。',
    engineBoundaryNote: '生产引擎不自动为所有个体物化自环边，避免图谱膨胀与误导业务统计。',
    initialEdges: [
      {
        id: 'refl-1',
        subjectId: 'firmware/v2',
        subjectLabel: '固件 v2',
        predicateId: 'compatibleWith',
        predicateLabel: '兼容',
        objectId: 'firmware/v1',
        objectLabel: '固件 v1',
      },
    ],
  },
  {
    id: 'irreflexive',
    code: '05/10',
    title: '非自反性（Irreflexive）',
    owlTerm: 'owl:IrreflexiveProperty',
    logicFormula: '∀x: ¬P(x,x)',
    businessUseCases: [
      { domain: '内控审批', example: '员工A —审批→ 员工A（禁止自己审批自己）' },
      { domain: '设备备机', example: '泵站A —互为备机→ 泵站B（对称 + 非自反合法共存）' },
    ],
    predictPrompt: '“互为备机”满足对称性（A备B则B备A），它能同时声明“非自反性”吗？',
    predictOptions: [
      { id: 'a', text: '不能，对称与非自反互相冲突' },
      { id: 'b', text: '可以！对称 + 非自反完全合法（A备B、B备A，但A不能备A）' },
      { id: 'c', text: '只有在封闭世界下才合法' },
    ],
    correctOptionId: 'b',
    antiIntuitionTrap:
      '黄金对比：非对称 ⇒ 必然非自反；但【对称 + 非自反】完全合法且高频（如“互为备机”、“配偶”、“同班同学”）。',
    engineBoundaryNote:
      '生产引擎不启用 OWL 非自反冲突推理；防止“自己审批自己”等自环违规需在 04 借助 pySHACL 约束拦截。',
    initialEdges: [
      {
        id: 'irrefl-1',
        subjectId: 'staff/emp-07',
        subjectLabel: '阿杰 #EMP-07',
        predicateId: 'approves',
        predicateLabel: '审批',
        objectId: 'staff/emp-12',
        objectLabel: '林琳 #EMP-12',
      },
    ],
  },
  {
    id: 'functional',
    code: '06/10',
    title: '函数性（Functional）★ 高频误区',
    owlTerm: 'owl:FunctionalProperty',
    logicFormula: '∀x,y,z: P(x,y) ∧ P(x,z) ⇒ y = z (owl:sameAs)',
    businessUseCases: [
      { domain: '茶饮订单', example: '#SO-101 —orderedBy→ #M-018 与 #M-209' },
      { domain: '主数据唯一值', example: '每笔订单逻辑上只能属于 1 个下单会员' },
    ],
    predictPrompt:
      '把 orderedBy 设为 owl:FunctionalProperty 后，若订单 #SO-101 同时连了 #M-018 和 #M-209，在默认 OWA 下会发生什么？',
    predictOptions: [
      { id: 'a', text: '立即像表单校验一样报错拦截多值' },
      { id: 'b', text: '不报错！而是自动推出 #M-018 owl:sameAs #M-209（认为他俩是同一人）' },
      { id: 'c', text: '自动删除后录入的 #M-209' },
    ],
    correctOptionId: 'b',
    antiIntuitionTrap:
      '全课程最高频误区：OWL 函数性 ≠ 表单唯一报错！默认 OWA 下它认为“同一人只是有两个别名”，要拦截多值脏数据必须用 SHACL sh:maxCount 1 或显式声明 owl:differentFrom。',
    engineBoundaryNote:
      '生产引擎不执行 owl:sameAs 自动实体合并；若要拦截“一单多会员”，请在 04 启用 pySHACL sh:maxCount 1（CWA 闭世界校验）。',
    initialEdges: [
      {
        id: 'func-1',
        subjectId: 'order/SO-101',
        subjectLabel: '门店订单 #SO-101',
        predicateId: 'orderedBy',
        predicateLabel: '下单会员',
        objectId: 'member/M-018',
        objectLabel: '王敏 #M-018',
      },
      {
        id: 'func-2',
        subjectId: 'order/SO-101',
        subjectLabel: '门店订单 #SO-101',
        predicateId: 'orderedBy',
        predicateLabel: '下单会员',
        objectId: 'member/M-209',
        objectLabel: '王敏 #M-209',
      },
    ],
  },
  {
    id: 'inverse-functional',
    code: '07/10',
    title: '反函数性（InverseFunctional）',
    owlTerm: 'owl:InverseFunctionalProperty',
    logicFormula: '∀x,y,z: P(x,z) ∧ P(y,z) ⇒ x = y (owl:sameAs)',
    businessUseCases: [
      {
        domain: '人员实体对齐',
        example: '阿杰 —持有工牌→ #Badge-07 且 Jie —持有工牌→ #Badge-07 ⇒ 阿杰 sameAs Jie',
      },
      { domain: '设备指纹对齐', example: '两张台账指向同一序列号硬件个体' },
    ],
    predictPrompt:
      '“阿杰”和“Jie”在两张表里分别指向同一张工牌实体 #Badge-07，开启反函数性会推出什么？',
    predictOptions: [
      { id: 'a', text: '推出 阿杰 owl:sameAs Jie，自动完成跨表实体对齐' },
      { id: 'b', text: '报错提示工牌重复发卡' },
      { id: 'c', text: '把 #Badge-07 复制成两张工牌' },
    ],
    correctOptionId: 'a',
    antiIntuitionTrap:
      '在 OWL 2 DL 中，反函数性只能用于对象属性（ObjectProperty）；若工牌号是字符串字面量而非实体节点，需使用 owl:hasKey 或映射主键约束。',
    engineBoundaryNote:
      '生产引擎不依手机号/唯一键自动归并个体；唯一标识与去重由 02 稳定 IRI 映射规则与 04 pySHACL 约束共同保障。',
    initialEdges: [
      {
        id: 'ifunc-1',
        subjectId: 'staff/ajie',
        subjectLabel: '阿杰',
        predicateId: 'holdsBadge',
        predicateLabel: '持有工牌',
        objectId: 'badge/Badge-07',
        objectLabel: '工牌 #Badge-07',
      },
      {
        id: 'ifunc-2',
        subjectId: 'staff/jie',
        subjectLabel: 'Jie',
        predicateId: 'holdsBadge',
        predicateLabel: '持有工牌',
        objectId: 'badge/Badge-07',
        objectLabel: '工牌 #Badge-07',
      },
    ],
  },
  {
    id: 'inverse-of',
    code: '08/10',
    title: '逆属性（InverseOf 公理）',
    owlTerm: 'owl:inverseOf',
    logicFormula: '∀x,y: P(x,y) ⇔ Q(y,x)',
    businessUseCases: [
      { domain: '双向导航', example: '王敏 —发起订单→ #SO-101 ⇔ #SO-101 —下单会员→ 王敏' },
      { domain: '告警追踪', example: '设备 —触发告警→ 告警 ⇔ 告警 —所属设备→ 设备' },
    ],
    predictPrompt:
      '为什么只录了“王敏 发起订单 #SO-101”，在 03 查询里从 #SO-101 查“下单会员”会查不到？',
    predictOptions: [
      { id: 'a', text: 'RDF 三元组天然有方向，必须声明 owl:inverseOf 或在查询里显式走反向路径' },
      { id: 'b', text: '所有关系在 RDF 里默认就是双向的' },
      { id: 'c', text: '需要重启数据库索引' },
    ],
    correctOptionId: 'a',
    antiIntuitionTrap:
      '解释了 03 本体查询中最常见的“反向路径查不到”困惑：关系是有向箭头，不声明逆属性就不会凭空生成反向三元组。',
    engineBoundaryNote:
      '生产引擎不自动派生 owl:inverseOf 反向边；查询双向导航可在 03 SPARQL 中直接使用反向路径（^predicate）。',
    initialEdges: [
      {
        id: 'inv-1',
        subjectId: 'member/M-018',
        subjectLabel: '王敏 #M-018',
        predicateId: 'placedOrder',
        predicateLabel: '发起订单',
        objectId: 'order/SO-101',
        objectLabel: '门店订单 #SO-101',
      },
    ],
  },
  {
    id: 'disjoint-with',
    code: '09/10',
    title: '类互斥（DisjointWith 公理）',
    owlTerm: 'owl:disjointWith',
    logicFormula: 'C ⊓ D ≡ ⊥ （两个类的成员不可有任何交集）',
    businessUseCases: [
      { domain: '茶饮门店', example: '直营店 vs 加盟店（同店不可兼属直营与加盟）' },
      { domain: '汽车配置', example: '运动套件 vs 越野套件' },
    ],
    predictPrompt:
      '若没有显式声明 owl:disjointWith，同时给静安店打上“直营店”和“加盟店”两个类，OWL 会报错吗？',
    predictOptions: [
      { id: 'a', text: '不会报错！OWL 默认同级兄弟类允许重叠共存，必须显式声明互斥才会冲突' },
      { id: 'b', text: '会立刻报错，任何两个子类天然互斥' },
      { id: 'c', text: '会自动删除其中一个 rdf:type' },
    ],
    correctOptionId: 'a',
    antiIntuitionTrap:
      '初学者常以为“兄弟类天然互斥”，但在开放世界下类默认可重叠（例如一人既是会员又是员工），必须显式写 owl:disjointWith 才能查出互斥错误。',
    engineBoundaryNote:
      '生产引擎不运行 owl:disjointWith DL 一致性推理；如需拦截互斥类冲突，需在 04 显式编写 pySHACL 规则校验。',
    initialEdges: [
      {
        id: 'disj-1',
        subjectId: 'store/S-01',
        subjectLabel: '静安旗舰店 #S-01',
        predicateId: 'rdfType',
        predicateLabel: '属于类型',
        objectId: 'class/DirectStore',
        objectLabel: '直营店（类）',
      },
    ],
  },
  {
    id: 'some-all-values',
    code: '10/10',
    title: '存在与全称量词（∃ / ∀ 公理）',
    owlTerm: 'owl:someValuesFrom / owl:allValuesFrom',
    logicFormula: '飞机 ⊑ ∃hasEngine.Engine vs 运动配置 ⊑ ∀hasPart.¬越野套件',
    businessUseCases: [
      { domain: '民航合规', example: '飞机必须有发动机（∃ 存在量词在 OWA 下漏录不报错）' },
      {
        domain: '选配互斥',
        example: '运动套件所有配件不得包含越野部件（∀ 全称量词遇到违规配件即报错）',
      },
    ],
    predictPrompt: '定义“飞机 ⊑ ∃hasEngine.Engine”后，录入一架飞机却不录发动机，OWL 推理会报错吗？',
    predictOptions: [
      { id: 'a', text: '会立刻报“缺少发动机”错误' },
      {
        id: 'b',
        text: '不会报错！OWA 假设发动机客观存在只是还没录入；要查漏填须用 SHACL minCount',
      },
      { id: 'c', text: '会自动生成一台虚拟发动机实体' },
    ],
    correctOptionId: 'b',
    antiIntuitionTrap:
      '存在量词（someValuesFrom）在 OWA 下只做分类线索不做漏填拦截；全称量词（allValuesFrom）在显式挂载非法部件时会触发冲突，与 04 关 domain/range 一脉相承。',
    engineBoundaryNote:
      '生产引擎不解析 OWL someValuesFrom / allValuesFrom 量词公理；必填存在性（sh:minCount）与值域限制（sh:class）统一由 04 pySHACL 闭世界校验承担。',
    initialEdges: [
      {
        id: 'quant-1',
        subjectId: 'aircraft/C919-01',
        subjectLabel: '飞机 #C919-01',
        predicateId: 'hasEngine',
        predicateLabel: '装配发动机',
        objectId: 'engine/LEAP-1C',
        objectLabel: '发动机 #LEAP-1C',
      },
      {
        id: 'quant-2',
        subjectId: 'config/SportTrim',
        subjectLabel: '运动套件配置',
        predicateId: 'hasPart',
        predicateLabel: '包含配件',
        objectId: 'part/CarbonSpoiler',
        objectLabel: '碳纤维尾翼',
      },
    ],
  },
] as const
