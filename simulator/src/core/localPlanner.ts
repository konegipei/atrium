// SPDX-FileCopyrightText: 2026 The Atrium Authors
// SPDX-License-Identifier: Apache-2.0

import {
  ApplianceId,
  EventWatchRule,
  HouseholdMcpState,
  InventoryItem,
  MealPlanItem,
  OutputLocale,
  RoomId,
  System2ToolCallLog,
  System2Trace,
  System2TriggerContext,
  nextCoreId,
} from './protocol';
import { M2MBus } from './m2mBus';
import { RobotBody } from './robotBody';
import { getStandPosForAppliance } from './floorplan';

export interface OrchestratorRuntime {
  bus: M2MBus;
  robot: RobotBody;
  getMcp: () => HouseholdMcpState;
  updateMcp: (updater: (draft: HouseholdMcpState) => void) => void;
  addEventWatch: (rule: Omit<EventWatchRule, 'id' | 'createdAtSec'>) => EventWatchRule;
  manageInventory?: (op: InventoryMutationOp) => { ok: boolean; inventoryCount: number; message: string };
  simTimeSec: number;
  simTime: string;
  locale: OutputLocale;
}

export type InventoryMutationOp =
  | { action: 'add'; item: Omit<InventoryItem, 'item_id'> }
  | { action: 'update'; itemId: string; patch: Partial<Omit<InventoryItem, 'item_id'>> }
  | { action: 'remove'; itemId: string };

export interface System2Orchestrator {
  handleTrigger(runtime: OrchestratorRuntime, ctx: System2TriggerContext): Promise<System2Trace>;
}

type ParsedGoal =
  | { kind: 'heat_oven'; modeId: 'mw_1000w' | 'mw_500w' | 'oven_grill'; urgent: boolean }
  | { kind: 'cook_rice'; modeId: 'rapid' | 'normal' | 'sweet_soak' }
  | { kind: 'cancel_rice' }
  | { kind: 'cancel_oven' }
  | { kind: 'set_climate'; modeId: 'power_cool' | 'stable_cool' | 'dehumidify_eco' | 'fan_only' | 'idle'; targetTempC?: number }
  | { kind: 'charge_robot'; urgent: boolean }
  | { kind: 'wash_laundry'; heavyDirt: boolean; forceDry: boolean }
  | { kind: 'boil_kettle' }
  | { kind: 'fill_bath' }
  | { kind: 'clean_rooms'; silent: boolean }
  | { kind: 'set_tv'; modeId: 'on' | 'idle' }
  | { kind: 'set_lighting'; modeId: 'off' | 'eco' | 'bright' }
  | { kind: 'set_guests'; hasGuests: boolean }
  | { kind: 'set_return_time'; time: string }
  | { kind: 'plan_meals' }
  | { kind: 'query_status'; topic: 'power' | 'inventory' | 'meal_plan' | 'robot' | 'general' };

/**
 * Silent Butler validator: ensures owner answers NEVER contain confirmation questions.
 */
export function sanitizeSilentButlerReply(text: string): string {
  const sentences = text
    .split(/(?<=[。！？?!.\n])\s*/)
    .map((s) => s.trim())
    .filter(Boolean)
    .filter((s) => !/(よろしいでしょうか|しますか|しましょうか|どうしますか|shall i|would you like|may i|should i|do you want)/i.test(s));
  return sentences.join(' ').trim();
}

/**
 * Compositional multi-goal parser across ALL 11 appliances (EN & JA).
 * Never short-circuits on a single branch.
 */
export function parseCompositeGoals(utterance: string): ParsedGoal[] {
  const text = utterance.trim();
  const lower = text.toLowerCase();
  const goals: ParsedGoal[] = [];

  const isQuestion =
    /[？?]/.test(text) ||
    /(教えて|何？|何ですか|なに|いくら|どう|status|what is|how much|what's in|inventory\?)/i.test(text);
  if (isQuestion) {
    if (/(電力|電気代|予算|上限|power|budget|watt|breaker)/i.test(lower)) {
      goals.push({ kind: 'query_status', topic: 'power' });
    } else if (/(冷蔵庫|食材|在庫|fridge|inventory)/i.test(lower)) {
      goals.push({ kind: 'query_status', topic: 'inventory' });
    } else if (/(献立|メニュー|meal|dinner plan)/i.test(lower)) {
      goals.push({ kind: 'query_status', topic: 'meal_plan' });
    } else if (/(ロボ|電池|バッテリー|robot|battery|soc|charge)/i.test(lower)) {
      goals.push({ kind: 'query_status', topic: 'robot' });
    } else {
      goals.push({ kind: 'query_status', topic: 'general' });
    }
    return goals;
  }

  // Return time mention
  const returnJa = text.match(/(\d{1,2})\s*時(?:(\d{1,2})分?)?.*(帰る|帰宅)/);
  const returnEn = lower.match(/(?:home|return|back)\s*(?:at|by)?\s*(\d{1,2})(?::(\d{2}))?/);
  if (returnJa) {
    goals.push({
      kind: 'set_return_time',
      time: `${String(Number(returnJa[1])).padStart(2, '0')}:${String(Number(returnJa[2] ?? 0)).padStart(2, '0')}`,
    });
  } else if (returnEn) {
    goals.push({
      kind: 'set_return_time',
      time: `${String(Number(returnEn[1])).padStart(2, '0')}:${String(Number(returnEn[2] ?? 0)).padStart(2, '0')}`,
    });
  }

  // Guests
  if (/(来客|友達|ゲスト|guest|visitor|friends coming)/i.test(text)) {
    goals.push({ kind: 'set_guests', hasGuests: true });
  }

  // Cancel dinner / rice / oven (support both JA noun-first and EN verb-first word orders)
  const cancelDinner =
    /(夜ご飯|晩ご飯|夕飯|ご飯|dinner).*(いらない|不要|キャンセル|外食|cancel|skip)/i.test(text) ||
    /(cancel|skip|no|don't need|do not need)\s+(?:tonight'?s?\s+)?(dinner|supper)/i.test(text);
  const cancelSideDish =
    /(おかず|oven|オーブン).*(いらない|不要|キャンセル|cancel|skip)/i.test(text) ||
    /(cancel|skip|stop)\s+(?:the\s+)?(oven|microwave)/i.test(text);
  if (cancelDinner) {
    goals.push({ kind: 'cancel_rice' });
    goals.push({ kind: 'cancel_oven' });
  } else if (cancelSideDish) {
    goals.push({ kind: 'cancel_oven' });
  }

  // Meal planning request (avoid intercepting dinner cancellation)
  if (
    !cancelDinner &&
    (/(献立|メニュー|夕飯|晩ご飯|晩ごはん).*(作って|考えて|提案|編成|決めて|更新|立てて)/i.test(text) ||
      /(plan|create|make|generate|suggest|update|rebuild)\s+(?:a\s+|the\s+|my\s+)?(meal plan|meals|menu|dinner)/i.test(text))
  ) {
    goals.push({ kind: 'plan_meals' });
  }

  // Oven / microwave
  if (
    !cancelDinner &&
    !cancelSideDish &&
    /(レンジ|オーブン|温め|あたため|チン|弁当|bento|microwave|oven|heat|reheat|grill|bake)/i.test(text)
  ) {
    const isGrill = /(グリル|オーブン|焼|grill|bake|roast)/i.test(text);
    const isEco = /(弱|500w|eco|low|gentle)/i.test(lower);
    const urgent = /(急いで|すぐ|強|1000w|fast|urgent|asap|quick)/i.test(text);
    goals.push({
      kind: 'heat_oven',
      modeId: isGrill ? 'oven_grill' : isEco ? 'mw_500w' : 'mw_1000w',
      urgent,
    });
  }

  // Rice cooker
  if (!cancelDinner && /(お米|米を炊|炊飯|rice|cook rice|炊いて)/i.test(text)) {
    const isRapid = Boolean(returnJa || returnEn) || /(急いで|早炊き|rapid|fast|quick|すぐ)/i.test(text);
    const isSweet = /(じっくり|熟成|slow|sweet)/i.test(text);
    goals.push({
      kind: 'cook_rice',
      modeId: isRapid ? 'rapid' : isSweet ? 'sweet_soak' : 'normal',
    });
  }

  // Washer / laundry
  if (/(洗濯|泥|ランドリー|laundry|wash|washer|部屋干し|花粉|乾燥)/i.test(text)) {
    const heavyDirt = /(泥|皮脂|mud|heavy|dirty|stain)/i.test(text);
    const forceDry = /(部屋干し|花粉|乾燥|pollen|indoor dry|\bdry\b)/i.test(text);
    goals.push({ kind: 'wash_laundry', heavyDirt, forceDry });
  }

  // Kettle
  if (/(ケトル|お湯|お茶|コーヒー|紅茶|kettle|boil|tea|coffee)/i.test(text)) {
    goals.push({ kind: 'boil_kettle' });
  }

  // Bath / water heater
  if (/(お風呂|湯はり|入浴|bath|tub|water heater)/i.test(text)) {
    goals.push({ kind: 'fill_bath' });
  }

  // Vacuum / cleaning
  if (/(掃除|掃除機|水拭き|vacuum|clean|mop|会議|meeting|静か|silent)/i.test(text)) {
    const silent = /(会議|meeting|静か|silent|quiet|mop|水拭き)/i.test(text);
    goals.push({ kind: 'clean_rooms', silent });
  }

  // TV
  if (/(テレビ|\btv\b)/i.test(text)) {
    const off = /(消して|止め|オフ|off|stop|turn off)/i.test(text);
    goals.push({ kind: 'set_tv', modeId: off ? 'idle' : 'on' });
  }

  // Lighting
  if (/(照明|電気|ライト|light|lamp)/i.test(text)) {
    const off = /(消して|オフ|off|turn off)/i.test(text);
    const eco = /(暗く|省エネ|eco|dim)/i.test(text);
    goals.push({ kind: 'set_lighting', modeId: off ? 'off' : eco ? 'eco' : 'bright' });
  }

  // Air conditioner / climate
  if (/(エアコン|冷房|除湿|暑い|蒸し暑|涼しく|cool|ac\b|air cond|dehumid|fan|temp|度|°c)/i.test(text)) {
    const tempJa = text.match(/(\d{2})\s*(?:度|℃)/);
    const tempEn = lower.match(/(\d{2})\s*(?:°c|c\b|deg)/);
    const targetTempC = tempJa ? Number(tempJa[1]) : tempEn ? Number(tempEn[1]) : undefined;
    const turnOff = /(エアコン|冷房|ac).*(消して|止め|オフ|off|stop)/i.test(text);
    const dehumid = /(除湿|蒸し暑|humid|dehumid)/i.test(text);
    const fanOnly = /(送風|fan)/i.test(text);
    const powerCool = (targetTempC !== undefined && targetTempC <= 23) || /(強|フル|power|turbo|暑い|hot)/i.test(text);

    goals.push({
      kind: 'set_climate',
      modeId: turnOff
        ? 'idle'
        : fanOnly
          ? 'fan_only'
          : dehumid
            ? 'dehumidify_eco'
            : powerCool
              ? 'power_cool'
              : 'stable_cool',
      targetTempC,
    });
  }

  // Robot charging
  if (/(充電|バッテリー|ドック|charge|dock|battery)/i.test(text)) {
    const urgent = /(急|急速|boost|fast|urgent)/i.test(text);
    goals.push({ kind: 'charge_robot', urgent });
  }

  return goals;
}

/**
 * Zero-Key Constraint-Based Local System 2 Planner (11 appliances, locale-aware EN/JA).
 * Protocol terms remain strictly English in both locales.
 */
export class LocalConstraintPlanner implements System2Orchestrator {
  public async handleTrigger(
    runtime: OrchestratorRuntime,
    ctx: System2TriggerContext
  ): Promise<System2Trace> {
    const startMs = performance.now();
    const locale: OutputLocale = ctx.locale ?? runtime.locale ?? 'en';
    const isJa = locale === 'ja';
    const toolCalls: System2ToolCallLog[] = [];
    const thoughts: string[] = [];
    let ownerReply: string | null = null;

    const recordTool = (toolName: string, args: Record<string, unknown>, result: unknown) => {
      toolCalls.push({
        turn: 1,
        toolName,
        args,
        result,
        latencyMs: 1,
      });
    };

    const budget = runtime.bus.getPowerBudget();
    const robotAvail = runtime.robot.getAvailabilitySummary();
    recordTool('inspect_home_state', {}, {
      totalW: runtime.bus.getTotalPowerW(),
      availablePowerBudgetW: budget.availablePowerBudgetW,
      robot: robotAvail,
    });
    thoughts.push(
      isJa
        ? `現在状態: 消費電力 ${runtime.bus.getTotalPowerW()}W / 上限 ${budget.availablePowerBudgetW}W、ロボット ${robotAvail.handsState}@${robotAvail.currentRoom} (SoC ${robotAvail.batterySocPct}%)`
        : `State: load=${runtime.bus.getTotalPowerW()}W / budget=${budget.availablePowerBudgetW}W, robot=${robotAvail.handsState}@${robotAvail.currentRoom} (SoC ${robotAvail.batterySocPct}%).`
    );

    // Handle autonomous bus / chaos events
    if (ctx.triggerType !== 'owner_utterance' && ctx.sourceEvent) {
      const evt = ctx.sourceEvent.payload?.event as string | undefined;
      const action = ctx.sourceEvent.payload?.action as string | undefined;

      if (evt === 'ROBOT_LOW_BATTERY') {
        thoughts.push(this.handleChargeGoal(runtime, false, isJa, recordTool, thoughts));
      } else if (action === 'BUDGET_DROP_CURTAILMENT' || evt === 'BUDGET_CURTAILED') {
        const curtailedId = ctx.sourceEvent.applianceId;
        const fromMode = ctx.sourceEvent.payload?.from_mode as string | undefined;
        thoughts.push(
          isJa
            ? `BUDGET_DROP_CURTAILMENT を ${curtailedId} (${fromMode}) で検知。PHYSICAL_LOCK 負荷を保護しつつ電力回復を監視します。`
            : `BUDGET_DROP_CURTAILMENT observed on ${curtailedId} (${fromMode}). Protecting PHYSICAL_LOCK loads and monitoring headroom.`
        );
      } else if (evt === 'BUDGET_CHANGED') {
        const prevW = Number(ctx.sourceEvent.payload?.previous_budget_w ?? 0);
        const nextW = Number(ctx.sourceEvent.payload?.available_power_budget_w ?? budget.availablePowerBudgetW);
        if (nextW > prevW) {
          thoughts.push(
            isJa
              ? `電力上限が拡大 (${prevW}W → ${nextW}W)。抑制中ノードの安全復帰を評価します。`
              : `Headroom expanded (${prevW}W -> ${nextW}W). Evaluating curtailed nodes for safe restoration.`
          );
          this.tryRestoreCurtailedNodes(runtime, isJa, recordTool, thoughts);
        }
      } else if (evt === 'POWER_YIELD_COMPLETE') {
        const restoreMode = ctx.sourceEvent.payload?.restore_mode as string | undefined;
        if (ctx.sourceEvent.applianceId && restoreMode) {
          this.dispatchWithBudgetArbitration(
            runtime,
            ctx.sourceEvent.applianceId,
            restoreMode,
            'Restore mode after temporary power yield',
            undefined,
            isJa,
            recordTool,
            thoughts
          );
        }
      } else if (evt === 'OBSTACLE_FOUND') {
        const room = (ctx.sourceEvent.payload?.room as RoomId) ?? 'living';
        const obstacleId = ctx.sourceEvent.payload?.obstacle_id as string | undefined;
        const pos = ctx.sourceEvent.payload?.pos as { x: number; y: number } | undefined;
        const rState = runtime.robot.getState();
        const alreadyQueued =
          obstacleId !== undefined &&
          (rState.activeTask?.targetObstacleId === obstacleId ||
            rState.taskQueue.some((tk) => tk.targetObstacleId === obstacleId));
        if (alreadyQueued) {
          thoughts.push(
            isJa
              ? `障害物 (${obstacleId}) の回収タスクは既にキュー登録済みのため重複配車をスキップしました。`
              : `Obstacle (${obstacleId}) clear task already active/queued — skipping duplicate dispatch.`
          );
        } else {
          const task = runtime.robot.enqueueTask({
            type: 'clear_obstacle',
            targetRoom: room,
            targetPos: pos,
            targetObstacleId: obstacleId,
            durationMin: 1.0,
            priority: 'high',
            description: isJa ? `${room}の障害物を回収` : `Clear floor obstacle in ${room}`,
          });
          recordTool('dispatch_robot_task', { type: 'clear_obstacle', room, obstacleId }, task);
          thoughts.push(
            isJa
              ? `OBSTACLE_FOUND を受信。執事ロボットを ${room} へ配車し障害物 (${obstacleId ?? ''}) を回収させます。`
              : `OBSTACLE_FOUND received. Dispatched robot to ${room} to clear obstacle ${obstacleId ?? ''}.`
          );
        }
      } else if (evt === 'WASH_COMPLETED') {
        const needsHanging = Boolean(ctx.sourceEvent.payload?.needs_hanging);
        if (needsHanging) {
          const task = runtime.robot.enqueueTask({
            type: 'post_appliance',
            targetRoom: 'laundry',
            targetApplianceId: 'washer-01',
            durationMin: 3.0,
            priority: 'normal',
            description: isJa ? '脱水完了後の洗濯物を手で干す' : 'Hang washed laundry to dry',
          });
          recordTool('dispatch_robot_task', { type: 'post_appliance', targetId: 'washer-01' }, task);
          thoughts.push(
            isJa
              ? 'WASH_COMPLETED（乾燥なし）を検知。執事ロボットの手干しタスクを追加しました。'
              : 'WASH_COMPLETED without drying detected. Queued robot laundry-hanging task.'
          );
        }
      } else if (evt === 'TARGET_TEMP_REACHED') {
        const task = runtime.robot.enqueueTask({
          type: 'post_appliance',
          targetRoom: 'kitchen',
          targetApplianceId: 'kettle-01',
          durationMin: 1.5,
          priority: 'normal',
          description: isJa ? '沸いたお湯でお茶を淹れて配膳' : 'Pour hot water and serve tea',
        });
        recordTool('dispatch_robot_task', { type: 'post_appliance', targetId: 'kettle-01' }, task);
        thoughts.push(
          isJa
            ? 'TARGET_TEMP_REACHED を検知。執事ロボットの配膳タスクを登録しました。'
            : 'TARGET_TEMP_REACHED received. Queued robot tea-serving task.'
        );
      } else if (evt === 'INVENTORY_CHANGED' || evt === 'MEAL_PLAN_REQUESTED') {
        this.applyMealPlanAndFreshnessGuard(runtime, evt, isJa, recordTool, thoughts);
      } else if (evt === 'HEAVY_DIRT_DETECTED') {
        this.handleWashGoal(runtime, true, false, isJa, recordTool, thoughts);
      }

      const latencyMs = Math.max(1, Math.round(performance.now() - startMs));
      return {
        id: nextCoreId('trace'),
        trigger: ctx.description,
        simTimeSec: ctx.simTimeSec,
        simTime: ctx.simTime,
        engine: 'local',
        summary: thoughts[thoughts.length - 1] ?? (isJa ? 'イベント評価完了' : 'Event evaluated.'),
        thoughtText: thoughts.join('\n'),
        toolCalls,
        turns: [{ turn: 1, thoughtText: thoughts.join('\n'), toolCalls, latencyMs }],
        latencyMs,
        ownerReply: null,
      };
    }

    // Parse composite goals from owner utterance
    const utterance = ctx.ownerUtterance ?? ctx.description;
    const goals = parseCompositeGoals(utterance);
    if (goals.length === 0) {
      thoughts.push(
        isJa
          ? '直接の機器制御ゴールが見つからないため、コンテキストのみ静かに記録しました。'
          : 'No direct appliance constraint change parsed; recording context note silently.'
      );
      const latencyMs = Math.max(1, Math.round(performance.now() - startMs));
      return {
        id: nextCoreId('trace'),
        trigger: ctx.description,
        simTimeSec: ctx.simTimeSec,
        simTime: ctx.simTime,
        engine: 'local',
        summary: thoughts[thoughts.length - 1],
        thoughtText: thoughts.join('\n'),
        toolCalls,
        turns: [{ turn: 1, thoughtText: thoughts.join('\n'), toolCalls, latencyMs }],
        latencyMs,
        ownerReply: null,
      };
    }

    for (const goal of goals) {
      switch (goal.kind) {
        case 'query_status': {
          ownerReply = sanitizeSilentButlerReply(this.buildFactualQueryReply(runtime, goal.topic, isJa));
          thoughts.push(
            isJa
              ? `明示的な質問（${goal.topic}）に事実のみ回答しました。`
              : `Explicit query (${goal.topic}) -> factual Silent Butler reply emitted.`
          );
          recordTool('emit_owner_answer', { topic: goal.topic }, { text: ownerReply });
          break;
        }
        case 'set_return_time': {
          runtime.updateMcp((draft) => {
            draft.schedule.expectedReturnTime = goal.time;
          });
          recordTool('update_household_context', { expectedReturnTime: goal.time }, { ok: true });
          thoughts.push(
            isJa ? `帰宅予定時刻を ${goal.time} に更新しました。` : `Updated expected return time to ${goal.time}.`
          );
          break;
        }
        case 'set_guests': {
          runtime.updateMcp((draft) => {
            draft.schedule.hasGuests = goal.hasGuests;
            draft.schedule.presenceStatus = goal.hasGuests ? 'guests_coming' : 'out';
          });
          recordTool('update_household_context', { hasGuests: goal.hasGuests }, { ok: true });
          thoughts.push(
            isJa ? '来客フラグを更新しました。' : 'Updated guest status in household schedule.'
          );
          break;
        }
        case 'heat_oven': {
          this.dispatchWithBudgetArbitration(
            runtime,
            'oven-01',
            goal.modeId,
            `Owner requested heating (${goal.modeId})`,
            goal.modeId === 'mw_1000w' ? 'mw_500w' : undefined,
            isJa,
            recordTool,
            thoughts
          );
          break;
        }
        case 'cook_rice': {
          this.dispatchWithBudgetArbitration(
            runtime,
            'rice-cooker-01',
            goal.modeId,
            `Owner requested rice cooking (${goal.modeId})`,
            undefined,
            isJa,
            recordTool,
            thoughts
          );
          break;
        }
        case 'cancel_rice': {
          const res = runtime.bus.dispatchCommand({
            targetId: 'rice-cooker-01',
            modeId: 'idle',
            simTimeSec: runtime.simTimeSec,
            reason: 'Owner canceled dinner',
          });
          recordTool('send_m2m_command', { targetId: 'rice-cooker-01', modeId: 'idle' }, {
            status: res.status,
            rejectionCode: res.rejectionCode,
            lockCode: res.lockCode,
          });
          if (res.status === 'NACK' && res.rejectionCode === 'PHYSICAL_LOCK') {
            const watch = runtime.addEventWatch({
              watchApplianceId: 'rice-cooker-01',
              conditionEvent: 'COOKING_COMPLETED',
              goalDescription: 'Portion and freeze cooked rice after pressurized cycle completes',
              followUpRobotTask: {
                type: 'post_appliance',
                targetRoom: 'kitchen',
                targetApplianceId: 'rice-cooker-01',
                durationMin: 3.0,
                priority: 'high',
                description: isJa
                  ? '炊き上がりご飯を小分け冷凍保存（PHYSICAL_LOCK リカバリー）'
                  : 'Portion cooked rice into freezer containers (PHYSICAL_LOCK recovery)',
              },
              oneShot: true,
            });
            recordTool('set_event_watch', { watchApplianceId: 'rice-cooker-01', event: 'COOKING_COMPLETED' }, { id: watch.id });
            thoughts.push(
              isJa
                ? `rice-cooker-01 は NACK: PHYSICAL_LOCK (${res.lockCode}) で停止不可。COOKING_COMPLETED 監視を登録し、完了後に小分け冷凍します。`
                : `rice-cooker-01 rejected cancel with NACK: PHYSICAL_LOCK (${res.lockCode}). Registered COOKING_COMPLETED watch to portion & freeze rice afterwards.`
            );
          } else {
            thoughts.push(
              isJa ? 'rice-cooker-01 を安全にキャンセルしました。' : 'rice-cooker-01 canceled cleanly while still modifiable.'
            );
          }
          break;
        }
        case 'cancel_oven': {
          const res = runtime.bus.dispatchCommand({
            targetId: 'oven-01',
            modeId: 'idle',
            simTimeSec: runtime.simTimeSec,
            reason: 'Owner canceled oven cooking',
          });
          recordTool('send_m2m_command', { targetId: 'oven-01', modeId: 'idle' }, { status: res.status, rejectionCode: res.rejectionCode });
          if (res.status === 'ACK') {
            thoughts.push(isJa ? 'oven-01 を待機状態へ戻しました。' : 'oven-01 returned to idle.');
          } else if (res.rejectionCode === 'PHYSICAL_LOCK') {
            runtime.addEventWatch({
              watchApplianceId: 'oven-01',
              conditionEvent: 'HEATING_COMPLETED',
              goalDescription: 'Retrieve dish after thermal lock completes',
              followUpRobotTask: {
                type: 'post_appliance',
                targetRoom: 'kitchen',
                targetApplianceId: 'oven-01',
                durationMin: 2.0,
                priority: 'normal',
                description: isJa ? 'オーブン調理完了後に取り出し保存' : 'Remove and store finished oven dish',
              },
              oneShot: true,
            });
            thoughts.push(
              isJa
                ? 'oven-01 は THERMAL_QUALITY_LOCK 中。完了後の取り出しタスクを登録しました。'
                : 'oven-01 is thermally locked; scheduled post-completion robot retrieval.'
            );
          }
          if (runtime.bus.getNode('fridge-01')) {
            this.dispatchWithBudgetArbitration(
              runtime,
              'fridge-01',
              'partial_freeze',
              'Extend fresh protein shelf life after dinner cancel',
              undefined,
              isJa,
              recordTool,
              thoughts
            );
          }
          break;
        }
        case 'wash_laundry': {
          this.handleWashGoal(runtime, goal.heavyDirt, goal.forceDry, isJa, recordTool, thoughts);
          break;
        }
        case 'boil_kettle': {
          this.dispatchWithBudgetArbitration(
            runtime,
            'kettle-01',
            'boil',
            'Owner requested boiling water',
            undefined,
            isJa,
            recordTool,
            thoughts
          );
          break;
        }
        case 'fill_bath': {
          this.dispatchWithBudgetArbitration(
            runtime,
            'water-heater-01',
            'fill_bath',
            'Owner requested bath fill',
            undefined,
            isJa,
            recordTool,
            thoughts
          );
          break;
        }
        case 'clean_rooms': {
          const modeId = goal.silent ? 'mop_silent' : 'vacuum_quiet';
          if (goal.silent) {
            runtime.updateMcp((draft) => {
              draft.schedule.presenceStatus = 'online_meeting';
            });
          }
          this.dispatchWithBudgetArbitration(
            runtime,
            'robo-vac-01',
            modeId,
            `Owner requested cleaning (${modeId})`,
            undefined,
            isJa,
            recordTool,
            thoughts
          );
          break;
        }
        case 'set_tv': {
          this.dispatchWithBudgetArbitration(runtime, 'tv-01', goal.modeId, 'TV control', undefined, isJa, recordTool, thoughts);
          break;
        }
        case 'set_lighting': {
          this.dispatchWithBudgetArbitration(runtime, 'lighting-all', goal.modeId, 'Lighting control', undefined, isJa, recordTool, thoughts);
          break;
        }
        case 'set_climate': {
          const acNode = runtime.bus.getNode('ac-01');
          const sensorPatch = goal.targetTempC !== undefined ? { target_temp_c: goal.targetTempC } : undefined;
          if (acNode && sensorPatch) acNode.updateSensors(sensorPatch);
          this.dispatchWithBudgetArbitration(
            runtime,
            'ac-01',
            goal.modeId,
            `Owner climate goal (${goal.modeId}${goal.targetTempC ? ` ${goal.targetTempC}°C` : ''})`,
            goal.modeId === 'power_cool' ? 'stable_cool' : undefined,
            isJa,
            recordTool,
            thoughts
          );
          break;
        }
        case 'charge_robot': {
          thoughts.push(this.handleChargeGoal(runtime, goal.urgent, isJa, recordTool, thoughts));
          break;
        }
        case 'plan_meals': {
          this.applyMealPlanAndFreshnessGuard(runtime, 'MEAL_PLAN_REQUESTED', isJa, recordTool, thoughts);
          break;
        }
      }
    }

    const latencyMs = Math.max(1, Math.round(performance.now() - startMs));
    return {
      id: nextCoreId('trace'),
      trigger: ctx.description,
      simTimeSec: ctx.simTimeSec,
      simTime: ctx.simTime,
      engine: 'local',
      summary: thoughts[thoughts.length - 1] ?? (isJa ? '制約解決完了' : 'Constraint solver completed.'),
      thoughtText: thoughts.join('\n'),
      toolCalls,
      turns: [{ turn: 1, thoughtText: thoughts.join('\n'), toolCalls, latencyMs }],
      latencyMs,
      ownerReply,
    };
  }

  private handleWashGoal(
    runtime: OrchestratorRuntime,
    heavyDirt: boolean,
    forceDry: boolean,
    isJa: boolean,
    recordTool: (name: string, args: Record<string, unknown>, result: unknown) => void,
    thoughts: string[]
  ): void {
    const mcp = runtime.getMcp();
    const robot = runtime.robot.getAvailabilitySummary();
    let modeId = 'standard_wash';
    if (forceDry || robot.isBusy || mcp.schedule.hasGuests) {
      modeId = 'wash_and_dry';
    } else if (heavyDirt) {
      modeId = mcp.budget.savingPriority ? 'soak_wash' : 'warm_40c_wash';
    }
    thoughts.push(
      isJa
        ? `洗濯トレードオフ評価: savingPriority=${mcp.budget.savingPriority}, robotBusy=${robot.isBusy}, hasGuests=${mcp.schedule.hasGuests} -> ${modeId}`
        : `Wash tradeoff: savingPriority=${mcp.budget.savingPriority}, robotBusy=${robot.isBusy}, hasGuests=${mcp.schedule.hasGuests} -> ${modeId}.`
    );
    this.dispatchWithBudgetArbitration(
      runtime,
      'washer-01',
      modeId,
      `Wash cycle selected (${modeId})`,
      modeId === 'warm_40c_wash' ? 'soak_wash' : undefined,
      isJa,
      recordTool,
      thoughts
    );
  }

  private dispatchWithBudgetArbitration(
    runtime: OrchestratorRuntime,
    targetId: ApplianceId,
    modeId: string,
    reason: string,
    downgradeFallbackMode: string | undefined,
    isJa: boolean,
    recordTool: (name: string, args: Record<string, unknown>, result: unknown) => void,
    thoughts: string[]
  ): boolean {
    if (!runtime.bus.getNode(targetId)) return false;

    const initial = runtime.bus.dispatchCommand({
      targetId,
      modeId,
      simTimeSec: runtime.simTimeSec,
      reason,
    });
    recordTool('send_m2m_command', { targetId, modeId, reason }, {
      status: initial.status,
      rejectionCode: initial.rejectionCode,
      excessW: initial.excessW,
      requiredActions: initial.requiredActions,
      lockCode: initial.lockCode,
    });

    if (initial.status === 'ACK') {
      thoughts.push(
        isJa
          ? `${targetId} → ${modeId} ACK（合計 ${runtime.bus.getTotalPowerW()}W）`
          : `${targetId} -> ${modeId} ACK (${runtime.bus.getTotalPowerW()}W total).`
      );
      return true;
    }

    if (initial.status === 'NACK' && initial.rejectionCode === 'PREP_REQUIRED') {
      const node = runtime.bus.getNode(targetId);
      const prepDurMin = node?.manifest.physicalIoRequirements.prep_duration_min ?? 1.5;
      const room = node?.manifest.room ?? 'kitchen';
      const task = runtime.robot.enqueueTask({
        type: 'prep_appliance',
        targetRoom: room,
        targetPos: getStandPosForAppliance(targetId),
        targetApplianceId: targetId,
        durationMin: prepDurMin,
        priority: 'high',
        description: isJa
          ? `${node?.manifest.shortName ?? targetId} の事前セット`
          : `Prep ${node?.manifest.shortName ?? targetId} (${initial.requiredActions?.[0] ?? 'load'})`,
      });
      recordTool('dispatch_robot_task', { type: 'prep_appliance', targetId, room, prepDurMin }, task);

      const watch = runtime.addEventWatch({
        watchApplianceId: 'butler-robot',
        conditionEvent: 'ROBOT_PREP_COMPLETED',
        goalDescription: `Auto-start ${targetId} (${modeId}) after physical prep completes`,
        followUpCommand: {
          targetId,
          mode: modeId,
          reason: `Resume ${modeId} after ROBOT_PREP_COMPLETED`,
        },
        oneShot: true,
      });
      recordTool('set_event_watch', { watchApplianceId: 'butler-robot', conditionEvent: 'ROBOT_PREP_COMPLETED', targetId, modeId }, { id: watch.id });
      thoughts.push(
        isJa
          ? `${targetId} は NACK: PREP_REQUIRED。執事ロボットを ${room} へ配車（${prepDurMin}分）し、ROBOT_PREP_COMPLETED 後に自動起動します。`
          : `${targetId} returned NACK: PREP_REQUIRED. Dispatched robot to ${room} (${prepDurMin}m) and armed ROBOT_PREP_COMPLETED watch to launch ${modeId}.`
      );
      return false;
    }

    if (initial.status === 'NACK' && initial.rejectionCode === 'PHYSICAL_LOCK') {
      thoughts.push(
        isJa
          ? `${targetId} は PHYSICAL_LOCK (${initial.lockCode}) 中のため変更を見送りました。`
          : `${targetId} is in PHYSICAL_LOCK (${initial.lockCode}). Respecting hardware guard.`
      );
      return false;
    }

    if (initial.status === 'HOLD' && initial.rejectionCode === 'HOLD_FOR_BUDGET') {
      const deficitW = initial.excessW ?? 0;
      const targetNode = runtime.bus.getNode(targetId);
      const yieldDurMin = Math.max(3, targetNode?.getModeSpec(modeId).durationMin || 5);
      thoughts.push(
        isJa
          ? `FAST_GATE_REFLEX (HOLD_FOR_BUDGET): ${targetId} (${modeId}) で ${deficitW}W 不足。優先度の低い可変負荷から一時退避します。`
          : `FAST_GATE_REFLEX HOLD_FOR_BUDGET on ${targetId} (${modeId}): deficit ${deficitW}W against ${runtime.bus.getPowerBudget().availablePowerBudgetW}W budget.`
      );

      let freedW = 0;
      const shedCandidates = runtime.bus
        .getAllNodes()
        .filter((n) => n.id !== targetId)
        .filter((n) => {
          const s = n.getSnapshot();
          return s.modifiable && s.currentPowerW > n.manifest.standbyPowerW;
        })
        .sort((a, b) => {
          const aScore = a.manifest.deterministicGuards.curtailment_priority + (a.manifest.category === 'inverter_room_air_conditioner' && !a.getSnapshot().sensors.thermal_buffer_available ? 35 : 0);
          const bScore = b.manifest.deterministicGuards.curtailment_priority + (b.manifest.category === 'inverter_room_air_conditioner' && !b.getSnapshot().sensors.thermal_buffer_available ? 35 : 0);
          return aScore - bScore;
        });

      for (const candidate of shedCandidates) {
        if (freedW >= deficitW) break;
        const cSnap = candidate.getSnapshot();
        const fallback = candidate.manifest.deterministicGuards.curtailment_fallback_mode;
        if (!candidate.hasMode(fallback) || cSnap.modeId === fallback) continue;

        const prevW = cSnap.currentPowerW;
        const shedRes = runtime.bus.dispatchCommand({
          targetId: candidate.id,
          modeId: fallback,
          simTimeSec: runtime.simTimeSec,
          reason: `Temporary power yield for ${targetId} (${modeId})`,
          options: {
            durationMin: yieldDurMin,
            revertToPreviousMode: true,
            bypassPrepCheck: true,
          },
        });
        recordTool('send_m2m_command', { targetId: candidate.id, modeId: fallback, revertToPreviousMode: true }, { status: shedRes.status });
        if (shedRes.status === 'ACK') {
          const delta = prevW - shedRes.snapshot.currentPowerW;
          freedW += delta;
          thoughts.push(
            isJa
              ? `退避: ${candidate.id} ${cSnap.modeId} → ${fallback} (-${delta}W)`
              : `Shed ${candidate.id}: ${cSnap.modeId} -> ${fallback} (-${delta}W for ${yieldDurMin}m).`
          );
        }
      }

      const retry = runtime.bus.dispatchCommand({
        targetId,
        modeId,
        simTimeSec: runtime.simTimeSec,
        reason: `Retry after power arbitration (-${freedW}W freed)`,
      });
      recordTool('send_m2m_command', { targetId, modeId, retry: true }, { status: retry.status, rejectionCode: retry.rejectionCode });
      if (retry.status === 'ACK') {
        thoughts.push(
          isJa
            ? `調停成功: ${targetId} → ${modeId} ACK（合計 ${runtime.bus.getTotalPowerW()}W）`
            : `Arbitration succeeded: ${targetId} -> ${modeId} ACK (${runtime.bus.getTotalPowerW()}W total).`
        );
        return true;
      }

      if (downgradeFallbackMode) {
        const fallbackRes = runtime.bus.dispatchCommand({
          targetId,
          modeId: downgradeFallbackMode,
          simTimeSec: runtime.simTimeSec,
          reason: `Power-constrained downgrade from ${modeId}`,
        });
        recordTool('send_m2m_command', { targetId, modeId: downgradeFallbackMode }, { status: fallbackRes.status });
        if (fallbackRes.status === 'ACK') {
          thoughts.push(
            isJa
              ? `出力抑制フォールバック: ${targetId} ${modeId} → ${downgradeFallbackMode} ACK`
              : `Downgraded ${targetId}: ${modeId} -> ${downgradeFallbackMode} ACK (${runtime.bus.getTotalPowerW()}W total).`
          );
          return true;
        }
      }
    }

    return false;
  }

  private handleChargeGoal(
    runtime: OrchestratorRuntime,
    urgent: boolean,
    isJa: boolean,
    recordTool: (name: string, args: Record<string, unknown>, result: unknown) => void,
    thoughts: string[]
  ): string {
    const robotState = runtime.robot.getState();
    if (!robotState.isDocked && robotState.activeTask?.type !== 'charge_at_dock') {
      const task = runtime.robot.enqueueTask({
        type: 'charge_at_dock',
        targetRoom: 'hallway',
        targetApplianceId: 'butler-dock-01',
        durationMin: 15,
        priority: urgent || robotState.batterySocPct <= 25 ? 'high' : 'normal',
        description: isJa
          ? `ドックへ帰還・充電 (${Math.round(robotState.batterySocPct)}% SoC)`
          : `Return to dock and charge (${Math.round(robotState.batterySocPct)}% SoC)`,
      });
      recordTool('dispatch_robot_task', { type: 'charge_at_dock' }, task);
    }

    const headroomW = runtime.bus.getPowerBudget().availablePowerBudgetW - runtime.bus.getTotalPowerW();
    const desiredMode =
      urgent && headroomW >= 1800
        ? 'wireless_boost'
        : headroomW >= 1200
          ? 'fast_charge'
          : 'trickle_charge';
    this.dispatchWithBudgetArbitration(
      runtime,
      'butler-dock-01',
      desiredMode,
      `Robot charging (${Math.round(robotState.batterySocPct)}% SoC, headroom ${headroomW}W)`,
      'trickle_charge',
      isJa,
      recordTool,
      thoughts
    );
    return isJa
      ? `充電計画: butler-dock-01 → ${desiredMode}（余力 ${headroomW}W）`
      : `Charging plan: butler-dock-01 -> ${desiredMode} (headroom ${headroomW}W).`;
  }

  private tryRestoreCurtailedNodes(
    runtime: OrchestratorRuntime,
    isJa: boolean,
    recordTool: (name: string, args: Record<string, unknown>, result: unknown) => void,
    thoughts: string[]
  ): void {
    const nodes = runtime.bus
      .getAllNodes()
      .filter((n) => Boolean(n.getSnapshot().curtailedFromMode))
      .sort(
        (a, b) =>
          b.manifest.deterministicGuards.curtailment_priority -
          a.manifest.deterministicGuards.curtailment_priority
      );

    for (const node of nodes) {
      const snap = node.getSnapshot();
      const targetMode = snap.curtailedFromMode;
      if (!targetMode || targetMode === snap.modeId) continue;
      const res = runtime.bus.dispatchCommand({
        targetId: node.id,
        modeId: targetMode,
        simTimeSec: runtime.simTimeSec,
        reason: 'Restore previously curtailed mode after budget recovery',
      });
      recordTool('send_m2m_command', { targetId: node.id, modeId: targetMode, restore: true }, { status: res.status });
      if (res.status === 'ACK') {
        thoughts.push(
          isJa
            ? `復帰: ${node.id} を ${targetMode} へ戻しました。`
            : `Restored ${node.id} from ${snap.modeId} back to ${targetMode}.`
        );
      }
    }
  }

  private applyMealPlanAndFreshnessGuard(
    runtime: OrchestratorRuntime,
    eventLabel: 'INVENTORY_CHANGED' | 'MEAL_PLAN_REQUESTED',
    isJa: boolean,
    recordTool: (name: string, args: Record<string, unknown>, result: unknown) => void,
    thoughts: string[]
  ): void {
    const mcp = runtime.getMcp();
    const rebuilt = this.buildInventoryMealPlan(mcp.inventory, isJa);
    runtime.updateMcp((draft) => {
      draft.mealPlan = rebuilt;
    });
    recordTool('update_household_context', { meal_plan_days: rebuilt.length }, { ok: true });
    thoughts.push(
      isJa
        ? `${eventLabel} を検知。最新在庫（${mcp.inventory.length}品目）の消費期限・食材区分から ${rebuilt.length} 日分の献立を再編成しました。`
        : `${eventLabel} detected. Rebuilt ${rebuilt.length}-day meal plan from ${mcp.inventory.length} live inventory item(s).`
    );
    const expiringSoon = mcp.inventory.some((i) => i.expiry_days <= 1 && i.zone === 'switch_room');
    if (expiringSoon && runtime.bus.getNode('fridge-01')) {
      this.dispatchWithBudgetArbitration(
        runtime,
        'fridge-01',
        'partial_freeze',
        'Preserve expiring protein via partial freeze (-3C)',
        undefined,
        isJa,
        recordTool,
        thoughts
      );
    }
  }

  private buildInventoryMealPlan(inventory: InventoryItem[], isJa: boolean): MealPlanItem[] {
    const sorted = [...inventory].sort((a, b) => a.expiry_days - b.expiry_days);
    if (sorted.length === 0) {
      return [
        {
          day: isJa ? '今日（夕食）' : 'Today (Dinner)',
          menu: isJa ? '食材補充後に献立を再編成' : 'Pending restock',
          ingredients: [],
          status: 'scheduled',
        },
      ];
    }

    const isMainProtein = (item: InventoryItem): boolean =>
      item.zone === 'switch_room' ||
      (item.zone === 'main_room' && /tofu|egg|natto|cheese|豆腐|卵|納豆|チーズ/i.test(item.name)) ||
      (item.zone === 'freezer' && /gyoza|shrimp|udon|餃子|えび|うどん/i.test(item.name));

    const isVegetable = (item: InventoryItem): boolean =>
      item.zone === 'veg_room' ||
      (item.zone === 'freezer' && /broccoli|edamame|corn|ブロッコリー|枝豆|コーン/i.test(item.name));

    const mains = sorted.filter(isMainProtein);
    const vegs = sorted.filter(isVegetable);
    const misoOrSoup = sorted.find((i) => /miso|味噌|noodle soup|めんつゆ/i.test(i.name));

    const labels = isJa
      ? ['今日（夕食）', '明日（夕食）', '明後日（夕食）']
      : ['Today (Dinner)', 'Tomorrow (Dinner)', 'Day 3 (Dinner)'];

    const usedIds = new Set<string>();
    const pickNext = (pool: InventoryItem[], allowReuseFallback: boolean): InventoryItem | null => {
      const fresh = pool.find((i) => !usedIds.has(i.item_id));
      if (fresh) {
        usedIds.add(fresh.item_id);
        return fresh;
      }
      return allowReuseFallback ? (pool[0] ?? null) : null;
    };

    const jaTemplates = [
      (main: string, veg: string, side: string | null) =>
        side ? `${main}と${veg}の炒め物・${side}` : `${main}と${veg}の炒め物`,
      (main: string, veg: string, side: string | null) =>
        side ? `${main}のグリル・${veg}の付け合わせ・${side}` : `${main}のグリル・${veg}の付け合わせ`,
      (main: string, veg: string, side: string | null) =>
        side ? `${main}と${veg}の和風ソテー・${side}` : `${main}と${veg}の和風ソテー`,
    ];
    const enTemplates = [
      (main: string, veg: string, side: string | null) =>
        side ? `${main} & ${veg} Stir-Fry with ${side}` : `${main} & ${veg} Stir-Fry`,
      (main: string, veg: string, side: string | null) =>
        side ? `Roasted ${main} with ${veg} & ${side}` : `Roasted ${main} with ${veg}`,
      (main: string, veg: string, side: string | null) =>
        side ? `Savory ${main} & ${veg} Skillet with ${side}` : `Savory ${main} & ${veg} Skillet`,
    ];

    return labels.map((day, idx) => {
      const main = pickNext(mains, true) ?? pickNext(sorted, true)!;
      const veg = pickNext(vegs, false) ?? sorted.find((i) => !usedIds.has(i.item_id) && i.item_id !== main.item_id) ?? null;
      if (veg) usedIds.add(veg.item_id);
      const secondVeg = vegs.find((i) => !usedIds.has(i.item_id) && i.expiry_days <= 4) ?? null;
      if (secondVeg) usedIds.add(secondVeg.item_id);

      const ingredients = [`${main.name} ${main.amount}`];
      if (veg) ingredients.push(`${veg.name} ${veg.amount}`);
      if (secondVeg) ingredients.push(`${secondVeg.name} ${secondVeg.amount}`);

      let sideLabel: string | null = null;
      if (secondVeg) {
        sideLabel = isJa
          ? misoOrSoup
            ? `${secondVeg.name}の味噌汁`
            : `${secondVeg.name}のサラダ`
          : misoOrSoup
            ? `${secondVeg.name} Soup`
            : `${secondVeg.name} Salad`;
        if (misoOrSoup && !ingredients.some((x) => x.startsWith(misoOrSoup.name))) {
          ingredients.push(misoOrSoup.name);
        }
      }

      const menu = veg
        ? (isJa ? jaTemplates[idx % jaTemplates.length] : enTemplates[idx % enTemplates.length])(
            main.name,
            veg.name,
            sideLabel
          )
        : isJa
          ? `${main.name}のシンプルソテー`
          : `Simple ${main.name} Grill`;

      return { day, menu, ingredients, status: 'modified' as const };
    });
  }

  private buildFactualQueryReply(
    runtime: OrchestratorRuntime,
    topic: 'power' | 'inventory' | 'meal_plan' | 'robot' | 'general',
    isJa: boolean
  ): string {
    const budget = runtime.bus.getPowerBudget();
    const totalW = runtime.bus.getTotalPowerW();
    const robot = runtime.robot.getAvailabilitySummary();
    const mcp = runtime.getMcp();

    switch (topic) {
      case 'power':
        return isJa
          ? `現在の総消費電力は ${totalW}W / 電力上限 ${budget.availablePowerBudgetW}W（契約上限 ${budget.breakerHardLimitW}W、source: ${budget.source}）です。`
          : `Total load: ${totalW}W / ${budget.availablePowerBudgetW}W budget (hard limit ${budget.breakerHardLimitW}W, source: ${budget.source}).`;
      case 'inventory':
        return mcp.inventory
          .map((item) =>
            isJa
              ? `${item.name}（${item.amount} / 残${item.expiry_days}日 / ${item.sensing_source}）`
              : `${item.name} (${item.amount}, exp ${item.expiry_days}d, ${item.sensing_source})`
          )
          .join(' / ');
      case 'meal_plan':
        return mcp.mealPlan.map((m) => `${m.day}: ${m.menu}`).join(' / ');
      case 'robot':
        return isJa
          ? `執事ロボット: ${robot.handsState} @ ${robot.currentRoom}、バッテリー ${robot.batterySocPct}%、待機タスク ${robot.queueLength}件。`
          : `Robot: ${robot.handsState} in ${robot.currentRoom}, battery ${robot.batterySocPct}%, queue ${robot.queueLength}.`;
      case 'general':
        return isJa
          ? `総電力 ${totalW}W/${budget.availablePowerBudgetW}W。ロボット ${robot.handsState}@${robot.currentRoom}（${robot.batterySocPct}%）。`
          : `Load ${totalW}W/${budget.availablePowerBudgetW}W. Robot ${robot.handsState} in ${robot.currentRoom} (${robot.batterySocPct}%).`;
    }
  }
}
