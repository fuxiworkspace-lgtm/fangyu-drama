<template>
  <button class="btn btn-sm" @click="show">导演流程与踩点</button>
  <Teleport to="body">
    <dialog ref="dialog" class="director-sheet" aria-label="本集创作工作台">
      <header>
        <h2>本集创作工作台</h2>
        <button class="btn btn-sm" @click="dialog.close()">关闭</button>
      </header>
      <nav>
        <button class="btn" :aria-pressed="tab === 'steps'" @click="tab = 'steps'">操作顺序</button
        ><button class="btn" :aria-pressed="tab === 'music'" @click="tab = 'music'">音乐踩点</button>
      </nav>
      <button v-if="tab === 'steps' && completed === null" class="btn btn-sm" @click="loadProgress">
        读取流程进度
      </button>
      <ol v-if="tab === 'steps'" class="steps">
        <li v-for="(step, index) in steps" :key="step[0]">
          <div>
            <b>{{ step[0] }}</b>
            <p>{{ step[1] }}</p>
          </div>
          <span class="step-controls">
            <button class="btn btn-sm" @click="go(step[2])">{{ step[3] }}</button>
            <button
              v-if="completed === index"
              class="btn btn-sm"
              :disabled="savingProgress"
              @click="setProgress(index + 1)"
            >
              确认完成
            </button>
            <button
              v-else-if="completed > index"
              class="btn btn-sm"
              :disabled="savingProgress"
              @click="setProgress(index)"
              :aria-label="'从' + step[0] + '重新核验'"
            >
              已确认 · 重审
            </button>
          </span>
        </li>
      </ol>
      <section v-else-if="ready">
        <div class="actions">
          <label><input type="checkbox" v-model="plan.enabled" /> 本集启用踩点表</label>
          <button class="btn btn-sm" :disabled="busy" @click="loadExample">填入走马灯示例</button>
          <button class="btn btn-sm" @click="load">重新读取</button>
        </div>
        <div class="fields">
          <label
            >每分钟拍数<input class="input" type="number" v-model.number="plan.bpm" min="20" max="400"
          /></label>
          <label
            >每小节拍数<input class="input" type="number" v-model.number="plan.beatsPerBar" min="1" max="16"
          /></label>
          <label
            >首个强拍（秒）<input
              class="input"
              type="number"
              v-model.number="plan.downbeat"
              min="0"
              step=".01"
          /></label>
          <label
            >剪辑帧率<input class="input" type="number" v-model.number="plan.fps" min="1" max="120"
          /></label>
          <label
            >配乐音量（0–1）<input
              class="input"
              type="number"
              v-model.number="plan.gain"
              min="0"
              max="1"
              step=".05"
          /></label>
        </div>
        <label class="track"
          >导入配乐 <input type="file" accept=".mp3,.wav,.m4a,.aac" :disabled="busy" @change="uploadTrack"
        /></label>
        <div v-if="plan.track" class="track">
          <span>{{ plan.track.name }}</span
          ><audio ref="player" :src="'/' + plan.track.path" controls preload="metadata"></audio
          ><button class="btn btn-sm" @click="plan.downbeat = playhead()">取播放位置为首拍</button
          ><button class="btn btn-sm" @click="plan.track = null">移除配乐</button>
        </div>
        <h3>成片分段</h3>
        <div class="scroll">
          <table>
            <thead>
              <tr>
                <th>段名</th>
                <th>净用秒数</th>
                <th>源片入点（秒）</th>
                <th>导出使用的分镜视频</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="(s, i) in plan.segments" :key="i">
                <td><input v-model="s.name" class="input" :aria-label="'段名' + (i + 1)" /></td>
                <td>
                  <input
                    v-model.number="s.net"
                    class="input"
                    type="number"
                    min=".01"
                    step=".01"
                    aria-label="净长"
                  />
                </td>
                <td>
                  <input
                    v-model.number="s.sourceIn"
                    class="input"
                    type="number"
                    min="0"
                    step=".01"
                    aria-label="源片入点"
                  />
                </td>
                <td>
                  <select class="input" v-model="s.storyboardId" aria-label="分镜视频">
                    <option :value="null">选择视频</option>
                    <option v-for="sb in clips" :key="sb.id" :value="sb.id">
                      S{{ sb.storyboard_number ?? sb.storyboardNumber }} {{ sb.title }}
                    </option>
                  </select>
                </td>
                <td><button class="btn btn-sm" @click="plan.segments.splice(i, 1)">移除</button></td>
              </tr>
            </tbody>
          </table>
        </div>
        <button
          class="btn btn-sm"
          @click="plan.segments.push({ name: '段' + (plan.segments.length + 1), net: 10, sourceIn: 0 })"
        >
          添加段落
        </button>
        <h3>动作与配乐落点</h3>
        <div class="scroll">
          <table>
            <thead>
              <tr>
                <th>动作／声音</th>
                <th>成片位置（秒）</th>
                <th>对齐方式</th>
                <th>静默秒数</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="(q, i) in plan.cues" :key="i">
                <td><input class="input" v-model="q.name" aria-label="动作名" /></td>
                <td>
                  <input
                    class="input"
                    type="number"
                    step=".01"
                    min="0"
                    v-model.number="q.at"
                    aria-label="目标时间"
                  />
                </td>
                <td>
                  <select class="input" v-model="q.mode" aria-label="对齐方式">
                    <option v-for="(v, k) in modes" :value="k" :key="k">{{ v }}</option>
                  </select>
                </td>
                <td>
                  <input
                    v-if="q.mode === 'silence'"
                    class="input"
                    type="number"
                    min=".01"
                    step=".1"
                    v-model.number="q.hold"
                    aria-label="静默时长"
                  />
                </td>
                <td><button class="btn btn-sm" @click="plan.cues.splice(i, 1)">移除</button></td>
              </tr>
            </tbody>
          </table>
        </div>
        <div class="actions">
          <button
            class="btn btn-sm"
            @click="plan.cues.push({ name: '动作落点', at: playhead(), mode: 'exact', hold: 0.6 })"
          >
            添加落点{{ plan.track ? '（当前播放位置）' : '' }}</button
          ><button class="btn btn-primary" :disabled="busy" @click="save">保存并计算</button>
        </div>
        <template v-if="sheet && !dirty">
          <h3>已保存的剪辑表 · {{ sheet.totalFrames }} 帧</h3>
          <div class="scroll">
            <table>
              <thead>
                <tr>
                  <th>动作</th>
                  <th>小节 · 拍</th>
                  <th>成片秒／帧</th>
                  <th>所在段</th>
                  <th>段内帧／源帧</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="q in sheet.cues" :key="q.order">
                  <td>{{ q.name }}</td>
                  <td>{{ q.bar ? q.bar + ' · ' + q.beat : modes[q.mode] }}</td>
                  <td>{{ q.seconds.toFixed(3) }} / {{ q.frame }}</td>
                  <td>{{ q.segment }}</td>
                  <td>{{ q.localFrame }} / {{ q.sourceFrame }}</td>
                </tr>
              </tbody>
            </table>
          </div>
          <div class="actions">
            <button class="btn" @click="download">下载踩点表</button
            ><button class="btn btn-primary" :disabled="busy || !canRender" @click="render">
              按表剪辑并导出
            </button>
          </div>
          <p>每段选一个已生成的视频即可导出。保留视频原声，配乐从成片零秒开始，静默只作用于配乐。</p>
        </template>
        <p v-else-if="dirty">保存后可查看新的准确帧位。</p>
      </section>
      <p v-else><button class="btn" @click="load">读取本集踩点表</button></p>
    </dialog>
  </Teleport>
</template>
<script setup>
import { toast } from 'vue-sonner'
import { api, uploadAPI } from '~/composables/useApi'
const props = defineProps({
  episodeId: { type: Number, required: true },
  shots: { type: Array, required: true },
})
const emit = defineEmits(['navigate', 'exported'])
const steps = [
  [
    '项目定约',
    '在项目选择导演角色、风格、画幅和模型；在集原文写净片长与单次上限。',
    'script:raw',
    '打开原文',
  ],
  ['工艺与拉片', '把地域、项目来源、参考片时间码和想借用的展示手法写入剧本备注。', 'script:raw', '填写备注'],
  ['命名与愿望', '确定标题、主角的动作和片尾回应。', 'script:raw', '编辑选题'],
  ['剧本节拍', '生成草稿，检查动作因果后采用。', 'script:rewrite', '查看剧本'],
  ['定妆与资产', '提取角色、场景、道具；选定母图并锁定主体特征。', 'prod:assets', '打开资产'],
  [
    '分镜预演',
    '在视频制作中生成分镜草稿，检查接点和资产。已有配乐时可先在音乐踩点页保存预定落点。',
    'prod:videos',
    '打开分镜',
  ],
  [
    '分段与音乐',
    '按模型档位留头尾余量，核对分段、源片入点和音乐落点后再生成视频提示词。',
    'music',
    '编排踩点',
  ],
  ['关键试片', '先做最难的一段，核对动作顺序和受光方向，再扩展全片。', 'prod:videos', '制作试片'],
  ['剪辑与验收', '在踩点表绑定素材后按净长导出；从成片列表检查节奏和原声。', 'export:merge', '查看成片'],
]
const modes = { exact: '贴动作原帧', beat: '吸附最近拍', bar: '吸附小节强拍', silence: '配乐静默' }
const blank = () => ({
  enabled: false,
  fps: 25,
  bpm: 100,
  beatsPerBar: 4,
  downbeat: 0,
  track: null,
  gain: 0.25,
  segments: [{ name: 'A', net: 10, sourceIn: 0 }],
  cues: [],
})
const dialog = ref(null),
  player = ref(null),
  tab = ref('steps'),
  ready = ref(false),
  busy = ref(false)
const plan = ref(blank()),
  revision = ref(0),
  sheet = ref(null),
  baseline = ref('')
const dirty = computed(() => JSON.stringify(plan.value) !== baseline.value)
const clips = computed(() =>
  props.shots.filter((s) => s.video_url || s.videoUrl || s.composed_video_url || s.composedVideoUrl),
)
const canRender = computed(() =>
  plan.value.segments.every((s) => clips.value.some((c) => c.id === s.storyboardId)),
)
const endpoint = () => '/episodes/' + props.episodeId + '/music-cues'
const playhead = () => Math.round((player.value?.currentTime || 0) * 1000) / 1000
const completed = ref(null),
  savingProgress = ref(false)
const progressEndpoint = () => '/episodes/' + props.episodeId + '/director-progress'
async function loadProgress() {
  try {
    completed.value = (await api.get(progressEndpoint())).completed
  } catch (error) {
    toast.error(error.message)
  }
}
async function setProgress(next) {
  if (savingProgress.value) return
  savingProgress.value = true
  try {
    const result = await api.put(progressEndpoint(), { previous: completed.value, completed: next })
    completed.value = result.completed
  } catch (error) {
    toast.error(error.message)
    await loadProgress()
  } finally {
    savingProgress.value = false
  }
}
function show() {
  dialog.value.showModal()
  loadProgress()
  if (!ready.value) load()
}
function go(key) {
  if (key === 'music') tab.value = 'music'
  else {
    dialog.value.close()
    emit('navigate', key)
  }
}
function adopt(data) {
  plan.value = data.plan || blank()
  revision.value = data.revision
  sheet.value = data.sheet
  baseline.value = JSON.stringify(plan.value)
  ready.value = true
}
async function load() {
  if (busy.value) return
  busy.value = true
  try {
    adopt(await api.get(endpoint()))
  } catch (e) {
    toast.error(e.message)
  } finally {
    busy.value = false
  }
}
async function save() {
  busy.value = true
  try {
    adopt(await api.put(endpoint(), { revision: revision.value, plan: plan.value }))
    toast.success('已保存本集踩点设置')
  } catch (e) {
    toast.error(e.message)
  } finally {
    busy.value = false
  }
}
function loadExample() {
  plan.value = {
    ...blank(),
    enabled: true,
    track: plan.value.track,
    downbeat: 0.4,
    segments: [12.4, 13.2, 11.6, 7.8].map((net, i) => ({ name: 'ABCD'[i], net, sourceIn: 0.4 })),
    cues: [
      { name: '前蹄试鼓', at: 10.12, mode: 'exact' },
      { name: '鼓面奔跑', at: 14.6, mode: 'beat' },
      { name: '展开折扇', at: 17.1, mode: 'bar' },
      { name: '试蹄落空，配乐让位', at: 24.2, mode: 'silence', hold: 0.8 },
      { name: '灯骨暗影移开', at: 32.4, mode: 'exact' },
      { name: '第二声自由蹄音', at: 44.4, mode: 'exact' },
    ],
  }
}
async function uploadTrack(event) {
  const file = event.target.files?.[0]
  if (!file) return
  busy.value = true
  try {
    const { path } = await uploadAPI.audio(file)
    plan.value.track = { name: file.name, path }
  } catch (e) {
    toast.error(e.message)
  } finally {
    busy.value = false
    event.target.value = ''
  }
}
function download() {
  const url = URL.createObjectURL(
    new Blob([JSON.stringify(sheet.value, null, 2)], { type: 'application/json' }),
  )
  const a = document.createElement('a')
  a.href = url
  a.download = 'episode-' + props.episodeId + '-music-cues.json'
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
async function render() {
  busy.value = true
  try {
    const result = await api.post('/merge/episodes/' + props.episodeId + '/merge', {
      storyboard_ids: plan.value.segments.map((s) => s.storyboardId),
      music_revision: revision.value,
    })
    toast.success('已提交踩点剪辑 #' + result.merge_id)
    dialog.value.close()
    emit('exported')
  } catch (e) {
    toast.error(e.message)
  } finally {
    busy.value = false
  }
}
</script>
<style scoped>
.director-sheet {
  width: min(920px, 94vw);
  max-height: 88vh;
  border: 1px solid var(--border);
  border-radius: 14px;
  background: var(--surface, #fff);
  color: var(--text-1, #292721);
  padding: 20px;
  overflow: auto;
}
.director-sheet::backdrop {
  background: #15151588;
}
header,
nav,
.actions,
.track {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
  margin: 10px 0;
}
header {
  justify-content: space-between;
}
h2 {
  margin: 0;
}
h3 {
  margin: 18px 0 5px;
}
nav button[aria-pressed='true'] {
  font-weight: 700;
  border-color: var(--accent);
}
.steps li {
  padding: 9px 4px;
  border-bottom: 1px solid var(--border);
}
.steps li div {
  display: inline-block;
  width: min(100%, calc(100% - 210px));
  min-width: min(240px, 100%);
  vertical-align: middle;
}
.step-controls {
  display: inline-flex;
  gap: 4px;
  flex-wrap: wrap;
}
.steps p,
p {
  margin: 2px 0;
  color: var(--text-2, #5c5852);
  line-height: 1.6;
}
.fields {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(110px, 1fr));
  gap: 10px;
}
.fields label {
  display: grid;
  gap: 4px;
}
.scroll {
  overflow: auto;
}
table {
  width: 100%;
  border-collapse: collapse;
  font-size: 13px;
}
td,
th {
  text-align: left;
  padding: 6px 4px;
  border-bottom: 1px solid var(--border);
}
.input {
  width: 100%;
  min-width: 66px;
}
audio {
  height: 32px;
  max-width: 100%;
}
</style>
