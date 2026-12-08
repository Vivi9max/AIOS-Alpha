import type { Project } from "@/lib/project/types";

export const supportedLocales = ["en", "zh-CN", "ja"] as const;

export type Locale = (typeof supportedLocales)[number];

export const DEFAULT_LOCALE: Locale = "en";
export const LOCALE_STORAGE_KEY = "aios-alpha-locale";

export const localeNames: Record<Locale, string> = {
  en: "English",
  "zh-CN": "简体中文",
  ja: "日本語",
};

const messages = {
  en: {
    "nav.chat": "Chat",
    "nav.memory": "Memory",
    "nav.tasks": "Tasks",
    "nav.projects": "Projects",
    "nav.dashboard": "Dashboard",
    "nav.settings": "Settings",
    "nav.handoff": "Handoff",
    "nav.allProjects": "All",
    "nav.open": "Open navigation menu",
    "nav.close": "Close navigation menu",

    "page.workspace": "Chat Workspace",
    "page.runtime": "AIOS Runtime",
    "page.release": "Release",
    "page.default": "AIOS Workspace",

    "runtime.online": "Runtime Online",
    "runtime.offline": "Runtime Offline",
    "runtime.provider": "Provider",

    "language.label": "Language",

    "handoff.eyebrow": "CONTINUITY CAPSULE",
    "handoff.title": "Independent Development Handoff",
    "handoff.description": "Everything another developer or AI needs to resume AIOS Alpha from the repository itself.",
    "handoff.checkpoint": "CURRENT CHECKPOINT",
    "handoff.next": "Next priority",
    "handoff.readFirst": "Read first",
    "handoff.verify": "Run and verify",
    "handoff.capabilities": "Working capabilities",
    "handoff.loading": "Loading handoff snapshot…",
    "handoff.error": "The handoff snapshot could not be loaded.",

    "workspace.heroTitle": "What will you accomplish today?",
    "workspace.heroDescription": "Plan projects, manage tasks, preserve memory and keep work moving with AIOS.",
    "workspace.quickActions": "Quick actions",
    "workspace.oneTap": "Start in one tap",
    "workspace.chatTitle": "AIOS Chat",
    "workspace.chatDescription": "Enter a goal, question or action to execute.",
    "workspace.action.newTask": "New task",
    "workspace.action.newTaskDescription": "Turn a goal into the next action",
    "workspace.action.memory": "Save information",
    "workspace.action.memoryDescription": "Preserve long-term context and preferences",
    "workspace.action.projects": "View projects",
    "workspace.action.projectsDescription": "Manage work already in motion",
    "workspace.action.ask": "Ask AIOS",
    "workspace.action.askDescription": "Plan, analyze or execute an action",

    "tasks.title": "Tasks",
    "tasks.description": "Create, update and complete your work tasks.",
    "tasks.guard": "Planner Execution Guard",
    "tasks.syncTitle": "Synchronizing execution policy",
    "tasks.syncReason": "Reading the Planner's current execution limits.",
    "tasks.emptyHint": "Tip: describe the outcome, not just the action, so Planner can route it accurately.",
    "tasks.concurrent": "Concurrent",
    "tasks.queue": "Task queue",
    "tasks.newTask": "New tasks",
    "tasks.allowed": "Allowed",
    "tasks.paused": "Paused",
    "tasks.currentAction": "Current action:",
    "tasks.titleLabel": "Task title",
    "tasks.descriptionLabel": "Task description (optional)",
    "tasks.create": "Create task",
    "tasks.processing": "Processing…",
    "tasks.list": "Task list",
    "tasks.loading": "Loading tasks…",
    "tasks.empty": "No tasks yet. Create your first task.",
    "tasks.loadFailed": "Unable to load tasks.",
    "tasks.retry": "Retry",
    "tasks.deleteConfirm": "Delete this task?",

    "runtime.title": "Runtime Control Center",
    "runtime.description": "Check whether AIOS is online, its active model, system modules and latest execution state.",
    "runtime.checking": "Checking…",
    "runtime.refresh": "Refresh status",
    "runtime.loadError": "Runtime status could not be loaded.",
    "runtime.modelNote": "Active AI model",
    "runtime.memoryNote": "Current memory records",
    "runtime.latencyNote": "Latest request latency",
    "runtime.success": "Success",
    "runtime.none": "None",
    "runtime.noRuns": "No execution recorded",
    "runtime.loadingModules": "Loading module status…",
    "runtime.openPlanner": "Open Planner",
    "runtime.openPlannerDescription": "Enter an outcome for AIOS to plan and execute",
    "runtime.openConsole": "Open Runtime Console",
    "runtime.openConsoleDescription": "Submit a single task directly to Runtime",
    "runtime.openTrace": "View Execution Trace",
    "runtime.openTraceDescription": "Inspect the latest real execution path",

    "planner.title": "Strategic Planner",
    "planner.description": "Describe the final outcome. Planner will understand the goal, define stages, select capabilities and invoke Runtime when needed.",
    "planner.runtimeStatus": "Runtime status",
    "planner.goalLabel": "What should AIOS ultimately accomplish?",
    "planner.goalHelp": "Describe the final outcome, not only an action. Clear goals produce more accurate execution paths.",
    "planner.goalHint": "Include: outcome · timeframe · success metric · constraints",
    "planner.waitingGoal": "Waiting for goal",
    "planner.goalClear": "Goal is clear",
    "planner.readyToPlan": "Ready to plan",
    "planner.addDetails": "Add more detail",
    "planner.goalRequired": "Enter the outcome you want AIOS to accomplish.",
    "planner.connectionError": "Planner Engine is unavailable. Try again shortly.",
    "planner.result": "Final outcome",
    "planner.timeframe": "Timeframe",
    "planner.successMetric": "Success metric",
    "planner.constraints": "Constraints",
    "planner.generating": "Generating plan…",
    "planner.planOnly": "Generate plan",
    "planner.executing": "Planning and executing…",
    "planner.planAndExecute": "Plan and execute",
    "planner.quickGoals": "Quick goals",
    "planner.tapToLoad": "Tap to load",

    "execution.loadError": "Execution plan could not be loaded.",
    "execution.connectionError": "Execution Engine is temporarily unavailable.",
    "execution.actionError": "Execution Engine could not complete the action.",
    "execution.loading": "Loading execution center",
    "execution.loadingDescription": "Synchronizing outcomes, milestones and tasks.",
    "execution.emptyTitle": "No execution queue yet",
    "execution.emptyDescription": "Create an outcome and turn its milestones into tasks to receive the next recommended action.",
    "execution.openOutcomes": "Open Outcome Center",
    "execution.retry": "Check again",
    "execution.description": "Turn long-term outcomes into the next action you can complete now.",
    "execution.syncing": "Syncing…",
    "execution.sync": "Sync progress",
    "execution.completed": "Completed",
    "execution.remaining": "Remaining",
    "execution.queueTotal": "Queue total",
    "execution.stage": "Current stage",
    "execution.outcomeComplete": "Outcome completed",
    "execution.outcomeCompleteDescription": "All related tasks are complete. Review the result or create the next outcome.",
    "execution.defaultAction": "Execute the most important current task.",
    "execution.milestone": "Current milestone",
    "execution.starting": "Starting…",
    "execution.startNext": "Start next",
    "execution.completing": "Completing…",
    "execution.completeCurrent": "Complete current task",
    "execution.viewOutcome": "View outcome",
    "execution.doing": "In progress",
    "execution.noDoing": "No tasks are in progress",
    "execution.todo": "Waiting",
    "execution.noTodo": "No tasks are waiting",
    "execution.done": "Completed",
    "execution.noDone": "Completed tasks will appear here",

    "projects.eyebrow": "AIOS Project Center",
    "projects.title": "Projects",
    "projects.description": "Choose a project to enter its workspace and system modules.",
    "projects.modules": "modules",
    "projects.open": "Open project",
    "projects.back": "Back to Projects",
    "projects.enterWorkspace": "Enter workspace",
    "projects.projectModules": "Project modules",
    "projects.openModule": "Open",
    "projects.status.running": "Running",
    "projects.status.planning": "Planning",
    "projects.status.building": "Building",
    "projects.status.waiting": "Waiting",
    "projects.moduleStatus.active": "Active",
    "projects.moduleStatus.ready": "Ready",
    "projects.moduleStatus.planned": "Planned",
    "projects.loading": "Loading project…",
    "projects.notFound": "Project not found.",
    "projects.loadError": "Unable to load project. Please try again.",
  },

  "zh-CN": {
    "nav.chat": "对话",
    "nav.memory": "记忆",
    "nav.tasks": "任务",
    "nav.projects": "项目",
    "nav.dashboard": "控制台",
    "nav.settings": "设置",
    "nav.handoff": "接续开发",
    "nav.allProjects": "全部",
    "nav.open": "打开导航菜单",
    "nav.close": "关闭导航菜单",

    "page.workspace": "对话工作区",
    "page.runtime": "AIOS 运行中心",
    "page.release": "发布中心",
    "page.default": "AIOS 工作区",

    "runtime.online": "运行正常",
    "runtime.offline": "运行离线",
    "runtime.provider": "模型服务",

    "language.label": "语言",

    "handoff.eyebrow": "持续开发胶囊",
    "handoff.title": "独立开发交接中心",
    "handoff.description": "让其他开发者或 AI 仅凭仓库即可继续推进 AIOS Alpha。",
    "handoff.checkpoint": "当前检查点",
    "handoff.next": "下一优先事项",
    "handoff.readFirst": "首先读取",
    "handoff.verify": "运行与验证",
    "handoff.capabilities": "已运行能力",
    "handoff.loading": "正在读取交接状态…",
    "handoff.error": "无法读取交接状态。",

    "workspace.heroTitle": "今天准备完成什么？",
    "workspace.heroDescription": "AIOS 可以帮助你规划项目、管理任务、保存记忆并持续推进工作。",
    "workspace.quickActions": "快捷操作",
    "workspace.oneTap": "一键开始",
    "workspace.chatTitle": "AIOS 对话",
    "workspace.chatDescription": "输入目标、问题或要执行的操作。",
    "workspace.action.newTask": "新建任务",
    "workspace.action.newTaskDescription": "把目标变成下一步行动",
    "workspace.action.memory": "记录信息",
    "workspace.action.memoryDescription": "保存长期资料和偏好",
    "workspace.action.projects": "查看项目",
    "workspace.action.projectsDescription": "管理正在推进的工作",
    "workspace.action.ask": "询问 AIOS",
    "workspace.action.askDescription": "规划、分析或执行操作",

    "tasks.title": "任务",
    "tasks.description": "创建、更新并完成你的工作任务。",
    "tasks.guard": "Planner 执行守卫",
    "tasks.syncTitle": "正在同步执行策略",
    "tasks.syncReason": "正在读取 Planner 当前运行限制。",
    "tasks.emptyHint": "提示：请描述最终结果，而不仅是一个动作，Planner 才能更准确地规划执行路径。",
    "tasks.concurrent": "并行执行",
    "tasks.queue": "任务队列",
    "tasks.newTask": "新增任务",
    "tasks.allowed": "允许",
    "tasks.paused": "已暂停",
    "tasks.currentAction": "当前行动：",
    "tasks.titleLabel": "任务标题",
    "tasks.descriptionLabel": "任务说明（可选）",
    "tasks.create": "创建任务",
    "tasks.processing": "处理中…",
    "tasks.list": "任务列表",
    "tasks.loading": "正在读取任务……",
    "tasks.empty": "还没有任务，先创建第一项任务。",
    "tasks.loadFailed": "任务读取失败，请重试。",
    "tasks.retry": "重试",
    "tasks.deleteConfirm": "确定删除这项任务吗？",

    "runtime.title": "运行控制中心",
    "runtime.description": "查看 AIOS 是否在线、当前模型、系统模块和最近执行状态。",
    "runtime.checking": "检查中…",
    "runtime.refresh": "刷新状态",
    "runtime.loadError": "Runtime 状态读取失败。",
    "runtime.modelNote": "当前 AI 模型",
    "runtime.memoryNote": "当前记忆记录",
    "runtime.latencyNote": "最近请求耗时",
    "runtime.success": "成功",
    "runtime.none": "暂无",
    "runtime.noRuns": "尚无执行记录",
    "runtime.loadingModules": "正在读取模块状态…",
    "runtime.openPlanner": "打开 Planner",
    "runtime.openPlannerDescription": "输入目标，由 AIOS 生成计划并调度执行",
    "runtime.openConsole": "打开 Runtime Console",
    "runtime.openConsoleDescription": "直接向 Runtime 提交单次任务",
    "runtime.openTrace": "查看 Execution Trace",
    "runtime.openTraceDescription": "查看最近一次真实执行过程",

    "planner.title": "战略规划器",
    "planner.description": "描述你希望得到的最终结果。Planner 将理解目标、拆解阶段、选择能力，并在需要时调度 Runtime 执行。",
    "planner.runtimeStatus": "Runtime 状态",
    "planner.goalLabel": "你希望 AIOS 最终完成什么？",
    "planner.goalHelp": "描述最终结果，而不是只输入一个动作。目标越明确，执行路线越准确。",
    "planner.goalHint": "建议包含：最终结果 · 时间范围 · 成功标准 · 已知限制",
    "planner.waitingGoal": "等待目标",
    "planner.goalClear": "目标清晰",
    "planner.readyToPlan": "可以规划",
    "planner.addDetails": "建议补充细节",
    "planner.goalRequired": "请输入希望 AIOS 最终完成的目标。",
    "planner.connectionError": "无法连接 Planner Engine，请稍后重试。",
    "planner.result": "最终结果",
    "planner.timeframe": "时间范围",
    "planner.successMetric": "成功标准",
    "planner.constraints": "限制条件",
    "planner.generating": "正在生成计划…",
    "planner.planOnly": "仅生成计划",
    "planner.executing": "正在规划并执行…",
    "planner.planAndExecute": "规划并执行",
    "planner.quickGoals": "快速目标",
    "planner.tapToLoad": "点击即可载入",

    "execution.loadError": "执行计划读取失败。",
    "execution.connectionError": "暂时无法连接 Execution Engine。",
    "execution.actionError": "Execution Engine 暂时无法完成操作。",
    "execution.loading": "正在载入执行中心",
    "execution.loadingDescription": "正在同步 Outcome、Milestone 和 Tasks。",
    "execution.emptyTitle": "尚未建立执行队列",
    "execution.emptyDescription": "创建 Outcome 并将里程碑生成为任务后，AIOS 会在这里推荐下一项行动。",
    "execution.openOutcomes": "打开 Outcome Center",
    "execution.retry": "重新检查",
    "execution.description": "将长期成果转换为当前可以立即完成的下一项行动。",
    "execution.syncing": "同步中…",
    "execution.sync": "同步进度",
    "execution.completed": "已完成",
    "execution.remaining": "待执行",
    "execution.queueTotal": "队列总数",
    "execution.stage": "当前阶段",
    "execution.outcomeComplete": "当前 Outcome 已完成",
    "execution.outcomeCompleteDescription": "所有关联任务均已完成，可以复盘成果或创建下一个 Outcome。",
    "execution.defaultAction": "执行当前最重要的任务。",
    "execution.milestone": "当前里程碑",
    "execution.starting": "启动中…",
    "execution.startNext": "开始下一项",
    "execution.completing": "完成中…",
    "execution.completeCurrent": "完成当前任务",
    "execution.viewOutcome": "查看成果",
    "execution.doing": "正在执行",
    "execution.noDoing": "目前没有执行中的任务",
    "execution.todo": "等待执行",
    "execution.noTodo": "目前没有等待任务",
    "execution.done": "已经完成",
    "execution.noDone": "完成的任务会显示在这里",

    "projects.eyebrow": "AIOS 项目中心",
    "projects.title": "项目",
    "projects.description": "选择项目，进入对应工作空间和系统模块。",
    "projects.modules": "个模块",
    "projects.open": "打开项目",
    "projects.back": "返回项目列表",
    "projects.enterWorkspace": "进入工作空间",
    "projects.projectModules": "项目模块",
    "projects.openModule": "打开",
    "projects.status.running": "运行中",
    "projects.status.planning": "规划中",
    "projects.status.building": "建设中",
    "projects.status.waiting": "等待中",
    "projects.moduleStatus.active": "运行中",
    "projects.moduleStatus.ready": "已就绪",
    "projects.moduleStatus.planned": "已规划",
    "projects.loading": "正在加载项目…",
    "projects.notFound": "未找到该项目。",
    "projects.loadError": "项目加载失败，请重试。",
  },

  ja: {
    "nav.chat": "チャット",
    "nav.memory": "メモリー",
    "nav.tasks": "タスク",
    "nav.projects": "プロジェクト",
    "nav.dashboard": "ダッシュボード",
    "nav.settings": "設定",
    "nav.handoff": "開発引継ぎ",
    "nav.allProjects": "すべて",
    "nav.open": "ナビゲーションを開く",
    "nav.close": "ナビゲーションを閉じる",

    "page.workspace": "チャットワークスペース",
    "page.runtime": "AIOS ランタイム",
    "page.release": "リリース",
    "page.default": "AIOS ワークスペース",

    "runtime.online": "ランタイム稼働中",
    "runtime.offline": "ランタイム停止中",
    "runtime.provider": "プロバイダー",

    "language.label": "言語",

    "handoff.eyebrow": "継続開発カプセル",
    "handoff.title": "独立開発引継ぎセンター",
    "handoff.description": "リポジトリだけで、別の開発者や AI が AIOS Alpha の開発を再開できます。",
    "handoff.checkpoint": "現在のチェックポイント",
    "handoff.next": "次の優先事項",
    "handoff.readFirst": "最初に読む",
    "handoff.verify": "実行と検証",
    "handoff.capabilities": "稼働中の機能",
    "handoff.loading": "引継ぎ情報を読み込み中…",
    "handoff.error": "引継ぎ情報を読み込めませんでした。",

    "workspace.heroTitle": "今日は何を達成しますか？",
    "workspace.heroDescription": "AIOS でプロジェクトを計画し、タスクとメモリーを管理して、仕事を前進させます。",
    "workspace.quickActions": "クイックアクション",
    "workspace.oneTap": "ワンタップで開始",
    "workspace.chatTitle": "AIOS チャット",
    "workspace.chatDescription": "目標、質問、または実行する操作を入力してください。",
    "workspace.action.newTask": "新規タスク",
    "workspace.action.newTaskDescription": "目標を次のアクションに変換",
    "workspace.action.memory": "情報を保存",
    "workspace.action.memoryDescription": "長期情報と設定を保存",
    "workspace.action.projects": "プロジェクトを表示",
    "workspace.action.projectsDescription": "進行中の作業を管理",
    "workspace.action.ask": "AIOS に質問",
    "workspace.action.askDescription": "計画、分析、操作を実行",

    "tasks.title": "タスク",
    "tasks.description": "作業タスクを作成、更新、完了します。",
    "tasks.guard": "Planner 実行ガード",
    "tasks.syncTitle": "実行ポリシーを同期中",
    "tasks.syncReason": "Planner の現在の実行制限を確認しています。",
    "tasks.emptyHint": "ヒント：操作だけでなく最終成果を記述すると、Planner がより正確に実行経路を計画できます。",
    "tasks.concurrent": "同時実行",
    "tasks.queue": "タスクキュー",
    "tasks.newTask": "新規タスク",
    "tasks.allowed": "許可",
    "tasks.paused": "一時停止",
    "tasks.currentAction": "現在のアクション：",
    "tasks.titleLabel": "タスク名",
    "tasks.descriptionLabel": "タスクの説明（任意）",
    "tasks.create": "タスクを作成",
    "tasks.processing": "処理中…",
    "tasks.list": "タスク一覧",
    "tasks.loading": "タスクを読み込み中…",
    "tasks.empty": "タスクはまだありません。最初のタスクを作成しましょう。",
    "tasks.loadFailed": "タスクを読み込めませんでした。もう一度お試しください。",
    "tasks.retry": "再試行",
    "tasks.deleteConfirm": "このタスクを削除しますか？",

    "runtime.title": "ランタイム管理センター",
    "runtime.description": "AIOS の稼働状況、使用中のモデル、システムモジュール、最新の実行状態を確認します。",
    "runtime.checking": "確認中…",
    "runtime.refresh": "状態を更新",
    "runtime.loadError": "ランタイム状態を読み込めませんでした。",
    "runtime.modelNote": "現在の AI モデル",
    "runtime.memoryNote": "現在のメモリー件数",
    "runtime.latencyNote": "最新リクエストの所要時間",
    "runtime.success": "成功",
    "runtime.none": "なし",
    "runtime.noRuns": "実行履歴はありません",
    "runtime.loadingModules": "モジュール状態を読み込み中…",
    "runtime.openPlanner": "Planner を開く",
    "runtime.openPlannerDescription": "目標を入力し、AIOS が計画して実行します",
    "runtime.openConsole": "Runtime Console を開く",
    "runtime.openConsoleDescription": "単一タスクを Runtime に直接送信します",
    "runtime.openTrace": "Execution Trace を表示",
    "runtime.openTraceDescription": "直近の実行経路を確認します",

    "planner.title": "戦略プランナー",
    "planner.description": "最終成果を説明してください。Planner が目標を理解し、段階と能力を選び、必要に応じて Runtime を実行します。",
    "planner.runtimeStatus": "Runtime 状態",
    "planner.goalLabel": "AIOS に最終的に何を達成させますか？",
    "planner.goalHelp": "操作だけでなく最終成果を説明してください。目標が明確なほど実行経路が正確になります。",
    "planner.goalHint": "含める項目：最終成果 · 期限 · 成功指標 · 制約",
    "planner.waitingGoal": "目標を待機中",
    "planner.goalClear": "明確な目標",
    "planner.readyToPlan": "計画可能",
    "planner.addDetails": "詳細を追加",
    "planner.goalRequired": "AIOS に達成させたい成果を入力してください。",
    "planner.connectionError": "Planner Engine に接続できません。しばらくしてから再試行してください。",
    "planner.result": "最終成果",
    "planner.timeframe": "期間",
    "planner.successMetric": "成功指標",
    "planner.constraints": "制約",
    "planner.generating": "計画を生成中…",
    "planner.planOnly": "計画のみ生成",
    "planner.executing": "計画して実行中…",
    "planner.planAndExecute": "計画して実行",
    "planner.quickGoals": "クイック目標",
    "planner.tapToLoad": "タップして読み込む",

    "execution.loadError": "実行計画を読み込めませんでした。",
    "execution.connectionError": "Execution Engine に一時的に接続できません。",
    "execution.actionError": "Execution Engine が操作を完了できませんでした。",
    "execution.loading": "実行センターを読み込み中",
    "execution.loadingDescription": "成果、マイルストーン、タスクを同期しています。",
    "execution.emptyTitle": "実行キューはまだありません",
    "execution.emptyDescription": "成果を作成し、マイルストーンをタスクに変換すると、次の推奨アクションが表示されます。",
    "execution.openOutcomes": "Outcome Center を開く",
    "execution.retry": "再確認",
    "execution.description": "長期成果を、今すぐ完了できる次のアクションに変換します。",
    "execution.syncing": "同期中…",
    "execution.sync": "進捗を同期",
    "execution.completed": "完了",
    "execution.remaining": "未実行",
    "execution.queueTotal": "キュー合計",
    "execution.stage": "現在の段階",
    "execution.outcomeComplete": "成果を完了しました",
    "execution.outcomeCompleteDescription": "関連タスクはすべて完了しました。成果を振り返るか、次の成果を作成できます。",
    "execution.defaultAction": "現在もっとも重要なタスクを実行します。",
    "execution.milestone": "現在のマイルストーン",
    "execution.starting": "開始中…",
    "execution.startNext": "次を開始",
    "execution.completing": "完了処理中…",
    "execution.completeCurrent": "現在のタスクを完了",
    "execution.viewOutcome": "成果を表示",
    "execution.doing": "実行中",
    "execution.noDoing": "実行中のタスクはありません",
    "execution.todo": "待機中",
    "execution.noTodo": "待機中のタスクはありません",
    "execution.done": "完了済み",
    "execution.noDone": "完了したタスクがここに表示されます",

    "projects.eyebrow": "AIOS プロジェクトセンター",
    "projects.title": "プロジェクト",
    "projects.description": "プロジェクトを選び、ワークスペースとシステムモジュールを開きます。",
    "projects.modules": "モジュール",
    "projects.open": "プロジェクトを開く",
    "projects.back": "プロジェクト一覧に戻る",
    "projects.enterWorkspace": "ワークスペースへ",
    "projects.projectModules": "プロジェクトモジュール",
    "projects.openModule": "開く",
    "projects.status.running": "稼働中",
    "projects.status.planning": "計画中",
    "projects.status.building": "構築中",
    "projects.status.waiting": "待機中",
    "projects.moduleStatus.active": "稼働中",
    "projects.moduleStatus.ready": "準備完了",
    "projects.moduleStatus.planned": "計画済み",
    "projects.loading": "プロジェクトを読み込み中…",
    "projects.notFound": "プロジェクトが見つかりません。",
    "projects.loadError": "プロジェクトを読み込めませんでした。もう一度お試しください。",
  },
} as const;

export type MessageKey = keyof (typeof messages)["en"];

export function isLocale(value: unknown): value is Locale {
  return (
    typeof value === "string" &&
    supportedLocales.includes(value as Locale)
  );
}

export function detectLocale(language?: string): Locale {
  const value = language?.toLowerCase() ?? "";

  if (value.startsWith("zh")) {
    return "zh-CN";
  }

  if (value.startsWith("ja")) {
    return "ja";
  }

  return DEFAULT_LOCALE;
}

export function translate(locale: Locale, key: MessageKey): string {
  return messages[locale][key] ?? messages[DEFAULT_LOCALE][key];
}

type ProjectCopy = Pick<Project, "name" | "description"> & {
  modules: Array<{
    name: string;
    description: string;
  }>;
};

const projectCopies: Record<Locale, Record<string, ProjectCopy>> = {
  en: {
    "aios-alpha": {
      name: "AIOS Alpha",
      description:
        "AIOS Alpha Runtime, Memory, Tasks, Planner and unified workspace.",
      modules: [
        {
          name: "AIOS Workspace",
          description: "Enter the main AIOS workspace",
        },
        {
          name: "Planner Engine",
          description: "Turn goals into executable workflows",
        },
        {
          name: "Runtime Control Center",
          description: "Inspect system, model and module status",
        },
        {
          name: "Execution Trace",
          description:
            "Inspect the latest execution and capability calls",
        },
        {
          name: "Memory",
          description: "Manage long-term memory and user profile",
        },
        {
          name: "Tasks",
          description: "Manage execution tasks created by plans",
        },
      ],
    },

    "content-os": {
      name: "Content OS",
      description:
        "A system for content research, production, publishing and growth validation.",
      modules: [
        {
          name: "Content Production Workspace",
          description:
            "Enter the content research and production workflow",
        },
        {
          name: "Content Tasks",
          description: "View content production tasks",
        },
      ],
    },

    "brain-engine": {
      name: "Brain Engine",
      description:
        "The core for goal understanding, planning, capability routing and Runtime execution.",
      modules: [
        {
          name: "Planner Engine",
          description:
            "Understand goals and generate execution workflows",
        },
        {
          name: "Runtime Control Center",
          description: "Inspect the actual AIOS Runtime state",
        },
        {
          name: "Runtime Console",
          description: "Submit tasks directly to Runtime",
        },
        {
          name: "Execution Trace",
          description:
            "Inspect the latest capability call records",
        },
      ],
    },

    "film-studio": {
      name: "Film Studio",
      description:
        "An AI multimodal system for concepts, shots, assets and content production.",
      modules: [
        {
          name: "Creative Production Workspace",
          description:
            "Enter the AI multimodal creative production workflow",
        },
      ],
    },
  },

  "zh-CN": {
    "aios-alpha": {
      name: "AIOS Alpha",
      description:
        "AIOS Alpha 运行中心、记忆、任务、规划器与统一工作空间。",
      modules: [
        {
          name: "AIOS 工作空间",
          description: "进入 AIOS 主工作空间",
        },
        {
          name: "Planner Engine",
          description: "将目标转换为可执行工作流",
        },
        {
          name: "运行控制中心",
          description: "查看系统、模型与模块状态",
        },
        {
          name: "执行追踪",
          description: "查看最近一次执行与能力调用",
        },
        {
          name: "记忆",
          description: "管理长期记忆与用户资料",
        },
        {
          name: "任务",
          description: "管理由计划生成的执行任务",
        },
      ],
    },

    "content-os": {
      name: "Content OS",
      description:
        "内容调研、生产、发布与增长验证系统。",
      modules: [
        {
          name: "内容生产工作空间",
          description: "进入内容调研与生产工作流",
        },
        {
          name: "内容任务",
          description: "查看内容生产任务",
        },
      ],
    },

    "brain-engine": {
      name: "Brain Engine",
      description:
        "目标理解、规划、能力路由与 Runtime 执行的核心。",
      modules: [
        {
          name: "Planner Engine",
          description: "理解目标并生成执行工作流",
        },
        {
          name: "运行控制中心",
          description: "查看 AIOS Runtime 实际状态",
        },
        {
          name: "Runtime Console",
          description: "直接向 Runtime 提交任务",
        },
        {
          name: "执行追踪",
          description: "查看最近一次能力调用记录",
        },
      ],
    },

    "film-studio": {
      name: "Film Studio",
      description:
        "AI 多模态创意、分镜、素材与内容生产系统。",
      modules: [
        {
          name: "创意生产工作空间",
          description: "进入 AI 多模态创意生产工作流",
        },
      ],
    },
  },

  ja: {
    "aios-alpha": {
      name: "AIOS Alpha",
      description:
        "AIOS Alpha の Runtime、Memory、Tasks、Planner、統合ワークスペース。",
      modules: [
        {
          name: "AIOS ワークスペース",
          description: "AIOS のメインワークスペースを開く",
        },
        {
          name: "Planner Engine",
          description: "目標を実行可能なワークフローに変換",
        },
        {
          name: "Runtime 管理センター",
          description:
            "システム、モデル、モジュールの状態を確認",
        },
        {
          name: "実行トレース",
          description:
            "最新の実行と機能呼び出しを確認",
        },
        {
          name: "メモリー",
          description:
            "長期メモリーとユーザー情報を管理",
        },
        {
          name: "タスク",
          description:
            "計画から生成された実行タスクを管理",
        },
      ],
    },

    "content-os": {
      name: "Content OS",
      description:
        "コンテンツの調査、制作、公開、成長検証を行うシステム。",
      modules: [
        {
          name: "コンテンツ制作ワークスペース",
          description:
            "コンテンツ調査と制作ワークフローを開く",
        },
        {
          name: "コンテンツタスク",
          description:
            "コンテンツ制作タスクを表示",
        },
      ],
    },

    "brain-engine": {
      name: "Brain Engine",
      description:
        "目標理解、計画、機能ルーティング、Runtime 実行の中核。",
      modules: [
        {
          name: "Planner Engine",
          description:
            "目標を理解して実行ワークフローを生成",
        },
        {
          name: "Runtime 管理センター",
          description:
            "AIOS Runtime の実際の状態を確認",
        },
        {
          name: "Runtime Console",
          description:
            "Runtime にタスクを直接送信",
        },
        {
          name: "実行トレース",
          description:
            "最新の機能呼び出し履歴を確認",
        },
      ],
    },

    "film-studio": {
      name: "Film Studio",
      description:
        "AI マルチモーダルの企画、ショット、素材、コンテンツ制作システム。",
      modules: [
        {
          name: "クリエイティブ制作ワークスペース",
          description:
            "AI マルチモーダル制作ワークフローを開く",
        },
      ],
    },
  },
};

export function projectCopy(
  locale: Locale,
  project: Project,
): ProjectCopy {
  if (locale === "zh-CN") {
    return {
      name: project.name,
      description: project.description,
      modules: project.modules.map(({ name, description }) => ({
        name,
        description,
      })),
    };
  }

  return (
    projectCopies[locale][project.id] ??
    projectCopies.en[project.id] ?? {
      name: project.name,
      description: project.description,
      modules: project.modules.map(({ name, description }) => ({
        name,
        description,
      })),
    }
  );
}
