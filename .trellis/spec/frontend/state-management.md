# 状态管理

> 本文件记录已经在项目中落地并可通过测试验证的状态契约。尚未覆盖的状态管理主题应在后续任务中按实际代码补充。

## 场景：导航卡片的自动排序与手动排序

### 1. 适用范围与触发条件

- 当修改卡片排序、分组数据结构、localStorage 持久化或 Cloudflare KV 同步时，必须遵守本节契约。
- 该契约用于避免手动拖拽写入的 `defaultOrder` 被点击频次排序立即覆盖。

### 2. 签名

```typescript
export type NavSortMode = "frequency" | "manual";

export interface NavGroup {
  id: string;
  title: string;
  defaultOrder?: number;
  sortMode?: NavSortMode;
}

export function sortNavItems(
  items: NavItem[],
  clickCounts: Record<string, number>,
  sortMode?: NavSortMode,
): NavItem[];

export function reorderNavItems(
  items: NavItem[],
  activeId: string,
  overId: string | null,
): NavItem[] | null;
```

### 3. 数据契约

- `NavGroup.sortMode` 是可选字段；缺失时必须解释为 `frequency`，以兼容旧的本地与 KV 数据。
- `frequency` 模式先按 `clickCount` 降序，再按卡片 `defaultOrder` 升序。
- `manual` 模式只按卡片 `defaultOrder` 升序，不允许点击次数改变展示顺序。
- 管理员首次成功拖拽某个分组的卡片时，必须同时写入：
  - `nav_custom_items`：当前分组全部卡片及重新编号后的 `defaultOrder`。
  - `nav_custom_groups`：当前分组覆盖数据及 `sortMode: "manual"`。
- `/api/nav` 的同步请求继续使用 `{ items: NavItem[], groups?: NavGroup[] }`；KV 中的 JSON 必须原样保留 `sortMode`。
- 编辑分组标题或描述时必须合并现有分组数据，不能丢弃 `sortMode`。

### 4. 校验与错误矩阵

| 条件 | 必须采取的行为 |
|------|----------------|
| `sortMode` 缺失 | 使用 `frequency`，不得要求迁移旧数据 |
| `sortMode === "manual"` | 忽略 `clickCounts`，只使用 `defaultOrder` |
| 新卡片没有 `defaultOrder` | 在手动模式中按兜底顺序 `999` 排在已有手动排序卡片之后 |
| 拖拽结束时 `over` 为空 | 不更新卡片、分组或待同步状态 |
| `active` 或 `over` 找不到有效索引 | 不更新任何持久化数据 |
| localStorage 或远端读取失败 | 沿用现有降级行为，不得让页面崩溃 |

### 5. 正常、基础与异常用例

- 正常：分组内点击次数不同，拖拽后写入连续的 `defaultOrder` 和 `sortMode: "manual"`，刷新及远端加载后顺序不变。
- 基础：旧分组没有 `sortMode`，继续按点击次数自动排序。
- 异常：卡片拖出可放置区域后松开，原顺序、localStorage 与 `hasPendingChanges` 均不改变。

### 6. 必需测试

- 自动排序：断言点击次数优先，次数相同再使用 `defaultOrder`。
- 手动排序：断言点击次数不影响结果，且缺少 `defaultOrder` 的新卡片位于末尾。
- 兼容性：断言省略 `sortMode` 等价于 `frequency`。
- 本地往返：通过 `saveCustomGroups` 和 `getCustomGroups` 断言 `sortMode` 保留。
- 云端往返：通过 `syncToRemote` 请求体和 `fetchRemoteData` 响应断言 `sortMode` 保留。
- 安全退出：拖拽没有有效 `over` 或索引时不得写入状态。

### 7. 错误与正确实现

错误：只更新卡片顺序，渲染时仍无条件按点击次数排序。

```typescript
const sorted = sortNavItems(items, clickCounts);
```

正确：拖拽时把分组切换为手动模式，渲染时将模式传给唯一的排序函数。

```typescript
const manualGroup = { ...group, sortMode: "manual" as const };
const sorted = sortNavItems(items, clickCounts, group.sortMode);
```
