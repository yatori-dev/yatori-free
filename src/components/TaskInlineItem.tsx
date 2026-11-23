import React, { useEffect, useId, useRef, useState } from "react";
import { Button } from "./ui/button";
import { Progress } from "./ui/progress";
import { formatLocalDateTime } from "@/lib/format";
import {
  Square,
  CheckCircle2,
  XCircle,
  Clock,
  ChevronDown,
  RefreshCw,
  Hourglass,
  Loader2,
} from "lucide-react";
import {
  getTask,
  getTaskConfigSnapshot,
  getTaskKind,
  getUserFacingErrorMessage,
  isAuthExitError,
  getTaskCourseIdentifiers,
  getTaskCoursesCustomSnapshot,
  type Task,
} from "@/lib/api";
import type { TaskProgressSnapshot } from "@/hooks/useTaskProgressPolling";
import {
  getTaskProgressBreakdown,
  getTaskProgressPercent,
} from "@/lib/taskProgressPresentation";
import { InlineError } from "./common/InlineError";
import { TaskCourseBadges } from "./task/TaskCourseBadges";
import { TaskCourseListDialog } from "./task/TaskCourseListDialog";
import { CollapsiblePanel } from "./ui/collapsible-panel";
import { TaskProgressPanel } from "./task/TaskProgressPanel";
import { TaskSettingsSnapshot } from "./task/TaskSettingsSnapshot";
import { isStoppedTaskNotFound } from "@/lib/taskStatus";
import { getTaskPresentation } from "@/lib/taskPresentation";
import { StopTaskConfirmDialog } from "./dashboard/StopTaskConfirmDialog";

interface TaskInlineItemProps {
  task: Task;
  courseNameByIdentifier?: Record<string, string>;
  snapshot?: TaskProgressSnapshot;
  onStopTask: (taskId: string) => void;
  hasAcceptedTaskStop: (taskId: string) => boolean;
  onUnauthorized?: () => void;
}

function getCompactErrorMessage(message: string) {
  const detail = message.includes(":")
    ? message.slice(message.indexOf(":") + 1)
    : message;
  const meaningfulParts = detail
    .split(/[，,]/)
    .map((part) => part.trim())
    .filter((part) => part && !/(?:^|\s)0\s*(?:门|个|项)(?:$|\s)/.test(part));

  return meaningfulParts.join("，");
}

function getProgressFallback(status: Task["status"], progressPercent = 0) {
  switch (status) {
    case "success":
      return {
        percent: 100,
        course: "已完成",
        chapter: "全部任务已结束",
      };
    case "waiting_daily_limit":
      return {
        percent: progressPercent,
        course: "等待调度恢复",
        chapter: "额度或休息限制，恢复后继续",
      };
    case "queued":
      return {
        percent: progressPercent,
        course: "排队中",
        chapter: "等待账号执行名额",
      };
    case "failed":
      return {
        percent: progressPercent,
        course: "执行失败",
        chapter: "未获得进度",
      };
    default:
      return {
        percent: progressPercent,
        course: "等待中...",
        chapter: "--",
      };
  }
}

function getAutoSubmitLabel(value: number | undefined) {
  if (value === undefined) {
    return "未记录";
  }

  if (value === 1) {
    return "直接提交";
  }

  if (value !== 0) {
    return "旧版提交策略";
  }

  return "仅保存不提交";
}

const VISIBLE_COURSE_COUNT = 3;

export const TaskInlineItem: React.FC<TaskInlineItemProps> = ({
  task,
  courseNameByIdentifier = {},
  snapshot,
  onStopTask,
  hasAcceptedTaskStop,
  onUnauthorized,
}) => {
  const [showDetails, setShowDetails] = useState(false);
  const [showCourseList, setShowCourseList] = useState(false);
  const [showAllCoursesInDialog, setShowAllCoursesInDialog] = useState(false);
  const [actionLoading, setActionLoading] = useState(false);
  const [stopConfirmOpen, setStopConfirmOpen] = useState(false);
  const [detailTask, setDetailTask] = useState<Task | null>(null);
  const [detailsLoading, setDetailsLoading] = useState(false);
  const [detailsError, setDetailsError] = useState("");
  const detailsRequestRef = useRef<AbortController | null>(null);
  const detailsId = useId();
  const { status: effectiveStatus, progress, configSnapshot } = getTaskPresentation({
    ...task,
    configSnapshot: detailTask?.configSnapshot ?? task.configSnapshot,
  }, snapshot);
  const taskConfigSnapshot = getTaskConfigSnapshot(configSnapshot);
  const taskKind = getTaskKind({ ...task, configSnapshot });

  useEffect(() => () => detailsRequestRef.current?.abort(), []);

  const loadTaskDetails = async () => {
    if (detailsRequestRef.current || detailTask || task.configSnapshot) return;
    const controller = new AbortController();
    detailsRequestRef.current = controller;
    setDetailsLoading(true);
    setDetailsError("");
    try {
      const response = await getTask(task.id, { signal: controller.signal });
      if (!controller.signal.aborted) setDetailTask(response.data);
    } catch (error) {
      if (controller.signal.aborted) return;
      if (isAuthExitError(error)) onUnauthorized?.();
      if (isStoppedTaskNotFound(error, effectiveStatus === "stopping" || effectiveStatus === "stopped" || hasAcceptedTaskStop(task.id))) return;
      setDetailsError(getUserFacingErrorMessage(error, "获取任务配置失败"));
    } finally {
      if (detailsRequestRef.current === controller) {
        detailsRequestRef.current = null;
        if (!controller.signal.aborted) setDetailsLoading(false);
      }
    }
  };

  const toggleDetails = () => {
    if (!showDetails) void loadTaskDetails();
    setShowDetails(!showDetails);
  };

  const handleAction = async (
    actionFn: (id: string) => void | Promise<void>,
    id: string,
  ) => {
    setActionLoading(true);
    try {
      await actionFn(id);
    } catch {
      return;
    } finally {
      setActionLoading(false);
    }
  };

  const getStatusDisplay = (
    status: Task["status"],
  ): {
    label: string;
    variant: "outline";
    icon: React.ReactNode;
    toneClass: string;
  } => {
    switch (status) {
      case "running":
        return {
          label: "运行中",
          variant: "outline",
          icon: <Loader2 className="h-3 w-3 animate-spin" />,
          toneClass: "text-info",
        };
      case "queued":
        return {
          label: "排队中",
          variant: "outline",
          icon: <Hourglass className="h-3 w-3" />,
          toneClass: "text-info",
        };
      case "waiting_daily_limit":
        return {
          label: "等待调度恢复",
          variant: "outline",
          icon: <Hourglass className="h-3 w-3" />,
          toneClass: "text-warning",
        };
      case "success":
        return {
          label: "已完成",
          variant: "outline",
          icon: <CheckCircle2 className="h-3 w-3" />,
          toneClass: "text-success",
        };
      case "failed":
        return {
          label: "失败",
          variant: "outline",
          icon: <XCircle className="h-3 w-3" />,
          toneClass: "text-danger",
        };
      case "stopping":
        return {
          label: "停止中",
          variant: "outline",
          icon: <Loader2 className="h-3 w-3 animate-spin" />,
          toneClass: "text-warning",
        };
      case "stopped":
        return {
          label: "已结束",
          variant: "outline",
          icon: <Clock className="h-3 w-3" />,
          toneClass: "text-muted-foreground",
        };
      default:
        return {
          label: "待执行",
          variant: "outline",
          icon: <Clock className="h-3 w-3" />,
          toneClass: "text-muted-foreground",
        };
    }
  };

  const statusInfo = getStatusDisplay(effectiveStatus);
  const snapshotStatuses: Task["status"][] = [
    "queued",
    "running",
    "waiting_daily_limit",
    "stopping",
    "stopped",
    "success",
    "failed",
  ];
  const stoppableStatuses: Task["status"][] = [
    "pending",
    "queued",
    "running",
    "waiting_daily_limit",
    "stopping",
  ];
  const hasUnitCounts =
    typeof progress?.totalUnits === "number" &&
    typeof progress?.completedUnits === "number";
  const progressBreakdown = getTaskProgressBreakdown(progress);
  const totalUnits = progressBreakdown.total;
  const completedUnits = progressBreakdown.completed;
  const derivedPercent = getTaskProgressPercent(progress);
  const progressFallback = getProgressFallback(effectiveStatus);
  const currentPercent =
    effectiveStatus === "success"
      ? 100
      : (derivedPercent ?? progressFallback.percent);
  const showProgress = progress && snapshotStatuses.includes(effectiveStatus);
  const taskErrorMessage = "";
  const isWorkTask = taskKind === "works";
  const taskUnitLabel = isWorkTask ? "作业" : "任务点";
  const displayTaskErrorMessage = (taskErrorMessage ?? "").replaceAll(
    "任务点",
    taskUnitLabel,
  );
  const canStopTask =
    stoppableStatuses.includes(task.status) ||
    stoppableStatuses.includes(effectiveStatus);
  const isStoppingTask =
    task.status === "stopping" || effectiveStatus === "stopping";

  const coursesCustom = getTaskCoursesCustomSnapshot(configSnapshot);
  const workAutoSubmitValue = coursesCustom?.workAutoSubmit;
  const examAutoSubmitValue = coursesCustom?.examAutoSubmit;
  const workAutoSubmitLabel = getAutoSubmitLabel(workAutoSubmitValue);
  const examAutoSubmitLabel = getAutoSubmitLabel(examAutoSubmitValue);
  const includeCourses = getTaskCourseIdentifiers({ ...task, configSnapshot });
  const percent = currentPercent;
  const hasProgress = effectiveStatus === "success" || derivedPercent !== null;
  const displayCourses = task.courseNames?.length ? task.courseNames : includeCourses?.map((courseIdentifier) => {
    const normalizedIdentifier = courseIdentifier.trim();
    const mappedName = courseNameByIdentifier[normalizedIdentifier];
    if (mappedName) {
      return mappedName;
    }
    return /^\d+$/.test(normalizedIdentifier) ? "未匹配课程" : courseIdentifier;
  });
  const allCourses = displayCourses ?? [];
  const hiddenCourses = allCourses.slice(VISIBLE_COURSE_COUNT);

  const isTerminal = [
    "success",
    "failed",
    "stopped",
  ].includes(effectiveStatus);
  const processedUnits = progressBreakdown.processed;
  const terminalSummary = (() => {
    if (effectiveStatus === "success") {
      return hasUnitCounts && totalUnits
        ? `已完成 ${completedUnits} / ${totalUnits} 个${taskUnitLabel}`
        : "任务已完成";
    }
    if (effectiveStatus === "stopped") {
      return hasUnitCounts && totalUnits
        ? `已处理 ${processedUnits} / ${totalUnits} 个${taskUnitLabel}`
        : "任务已结束";
    }

    const failureSummary = progressBreakdown.failedCategories.length
      ? `失败：${progressBreakdown.failedCategories
          .map(({ label, count }) => `${label} ${count} 个`)
          .join("、")}`
      : "";
    const unresolvedSummary = progressBreakdown.unresolvedCategories.length
      ? `待确认：${progressBreakdown.unresolvedCategories
          .map(({ label, count }) => `${label} ${count} 个`)
          .join("、")}`
      : "";
    const unfinishedSummary = progressBreakdown.unfinished > 0
      ? `学习通未完成章节任务点 ${progressBreakdown.unfinished} 个`
      : "";
    const unitSummary = hasUnitCounts && totalUnits
      ? `已处理 ${processedUnits} / ${totalUnits} 个${taskUnitLabel}`
      : "";
    const compactError = displayTaskErrorMessage
      ? getCompactErrorMessage(displayTaskErrorMessage)
      : "";
    const errorSummary =
      compactError;
    return (
      [unitSummary, failureSummary, unresolvedSummary, unfinishedSummary, errorSummary]
        .filter(Boolean)
        .join("，") ||
      (effectiveStatus === "failed" ? "任务未成功完成" : "部分任务未完成")
    );
  })();

  return (
    <article
      className="@container group flex w-full min-w-0 flex-col gap-3 border-b border-border py-4 sm:py-5"
    >
      <div className="flex min-w-0 flex-col gap-2.5 @3xl:grid @3xl:grid-cols-[minmax(0,1.4fr)_8rem_minmax(14rem,1fr)_auto] @3xl:items-center @3xl:gap-x-6 @3xl:gap-y-3">
        <div className="min-w-0 space-y-1.5">
          <div className="flex min-w-0 items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2">
              <h4 className="truncate text-sm font-semibold">
                {taskKind === "works" ? "作业" : taskKind === "exams" ? "考试" : taskKind === "task_points" ? "章节任务" : "学习任务"}
              </h4>
              <span className="shrink-0 text-xs tabular-nums text-muted-foreground" title={task.id}>#{task.id.substring(0, 8)}</span>
            </div>
            <span className={`flex shrink-0 items-center gap-1.5 text-xs @3xl:hidden ${statusInfo.toneClass}`}>
              {statusInfo.icon}<span>{statusInfo.label}</span>
            </span>
          </div>
          <TaskCourseBadges
            courses={displayCourses}
            onShowMore={(showAll) => {
              setShowAllCoursesInDialog(Boolean(showAll));
              setShowCourseList(true);
            }}
          />
          {!isTerminal && (progress?.currentTitle || progress?.currentChapter) && (
            <p className="truncate text-xs text-muted-foreground" title={progress.currentTitle || progress.currentChapter}>
              {progress.currentTitle || progress.currentChapter}
            </p>
          )}
          <p className="truncate text-xs text-muted-foreground">
            {task.createdAt ? `创建于 ${formatLocalDateTime(task.createdAt)}` : task.startedAt ? `启动于 ${formatLocalDateTime(task.startedAt)}` : "尚未启动"}
          </p>
        </div>

        <span className={`hidden min-w-0 items-center gap-1.5 text-xs @3xl:col-start-2 @3xl:row-start-1 @3xl:flex ${statusInfo.toneClass}`}>
          {statusInfo.icon}<span>{statusInfo.label}</span>
        </span>

        <div className="flex items-center justify-between gap-3 @3xl:contents">
          <div className="min-w-0 flex-1 space-y-1.5 @3xl:col-start-3 @3xl:row-start-1">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="truncate text-muted-foreground">
                {hasUnitCounts ? `已处理 ${processedUnits} / ${totalUnits}` : "执行进度"}
              </span>
              <span className="shrink-0 font-medium tabular-nums">{hasProgress ? `${percent}%` : "暂无进度"}</span>
            </div>
            {hasProgress && <Progress value={percent} className="h-1.5 bg-muted" />}
          </div>
          <div className="flex shrink-0 items-center gap-1 @3xl:col-start-4 @3xl:row-start-1 @3xl:self-center">
            <Button size="icon" variant="ghost" onClick={toggleDetails} aria-expanded={showDetails} aria-controls={detailsId} aria-label={showDetails ? "收起任务详情" : "展开任务详情"} title={showDetails ? "收起任务详情" : "展开任务详情"} className="h-9 w-9 text-muted-foreground">
              <ChevronDown className={`motion-disclosure-chevron h-4 w-4 ${showDetails ? "rotate-180" : ""}`} />
            </Button>
            {canStopTask && <Button size="icon" variant="ghost" disabled={isStoppingTask || actionLoading} onClick={() => setStopConfirmOpen(true)} aria-label={isStoppingTask ? "任务停止中" : "停止任务"} title={isStoppingTask ? "任务停止中" : "停止任务"} className="h-9 w-9 text-danger hover:bg-danger-container hover:text-danger">
              {actionLoading || isStoppingTask ? <RefreshCw className="h-4 w-4 animate-spin motion-reduce:animate-none" /> : <Square className="h-3.5 w-3.5" />}
            </Button>}
          </div>
        </div>
      </div>

      <StopTaskConfirmDialog
        open={stopConfirmOpen}
        onOpenChange={setStopConfirmOpen}
        onConfirm={() => void handleAction(onStopTask, task.id)}
      />

      <TaskCourseListDialog
        courses={showAllCoursesInDialog ? allCourses : hiddenCourses}
        title={showAllCoursesInDialog ? `全部 ${allCourses.length} 门课程` : undefined}
        open={showCourseList}
        onOpenChange={setShowCourseList}
      />

      {isTerminal && (
        <div
          className={`flex min-w-0 items-start gap-2 text-xs ${statusInfo.toneClass}`}
        >
          {effectiveStatus === "success" && (
            <CheckCircle2 className="h-4 w-4 shrink-0" />
          )}
          {effectiveStatus === "failed" && (
            <XCircle className="h-4 w-4 shrink-0" />
          )}
          <span className="min-w-0 wrap-anywhere">{terminalSummary}</span>
        </div>
      )}

      {displayTaskErrorMessage && !isTerminal && (
        <InlineError
          title="任务执行异常"
          className="bg-danger-container/40 font-sans"
        >
          {displayTaskErrorMessage}
        </InlineError>
      )}

      {snapshot?.errorMessage && (
        <InlineError title="任务进度加载失败">{snapshot.errorMessage}</InlineError>
      )}

      <CollapsiblePanel
        id={detailsId}
        open={showDetails}
      >
        <div className="min-h-0 space-y-4 overflow-hidden">
          {showProgress && progress && (
            <TaskProgressPanel progress={progress} />
          )}
          <div className="mb-3 space-y-3">
            <div className="flex flex-col gap-1 text-xs text-muted-foreground">
              <div className="flex min-w-0 flex-wrap justify-between gap-x-3 gap-y-0.5">
                <span className="shrink-0">启动时间</span>
                <span className="text-right wrap-anywhere">
                  {task.startedAt
                    ? formatLocalDateTime(task.startedAt)
                    : "未启动"}
                </span>
              </div>
              {task.stoppedAt && (
                <div className="flex min-w-0 flex-wrap justify-between gap-x-3 gap-y-0.5">
                  <span className="shrink-0">结束时间</span>
                  <span className="text-right wrap-anywhere">
                    {formatLocalDateTime(task.stoppedAt)}
                  </span>
                </div>
              )}
            </div>
          </div>
          {detailsLoading ? (
            <div className="flex items-center gap-2 border-t border-border pt-3 text-xs text-muted-foreground" role="status">
              <RefreshCw className="h-3.5 w-3.5 animate-spin motion-reduce:animate-none" aria-hidden="true" />正在加载任务配置
            </div>
          ) : detailsError ? (
            <InlineError title="任务配置加载失败">
              {detailsError}
              <Button variant="link" size="sm" className="ml-2 h-auto p-0 text-current" onClick={() => void loadTaskDetails()}>重试</Button>
            </InlineError>
          ) : taskConfigSnapshot ? (
            <TaskSettingsSnapshot
              config={taskConfigSnapshot}
              coursesCustom={coursesCustom ?? {}}
              workAutoSubmitLabel={workAutoSubmitLabel}
              examAutoSubmitLabel={examAutoSubmitLabel}
            />
          ) : (
            <div className="mt-1 min-w-0 w-full border-t border-border pt-3 text-xs text-muted-foreground">
              {detailTask ? "任务未保存配置快照" : "展开后加载任务配置"}
            </div>
          )}
        </div>
      </CollapsiblePanel>
    </article>
  );
};
