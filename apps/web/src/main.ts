import './styles.css'
import { startFlow } from './flow.js'
import { personFields, placeList, reuseButton, themeChips, wirePerson, wireReuse } from './form.js'
import { shareLink } from './share.js'
import { wireSheetButtons } from './sheet.js'
import { soonCard, themeById, themeCard, THEMES, type ThemeId } from './themes.js'
import { icon, mountChrome } from './ui.js'

mountChrome()

const price = document.querySelector('#hero-price')
if (price) price.innerHTML = `${icon.date}<span>미리보기 무료<small>전체 대추야자 1알 990원</small></span>`

const FAQ: Array<[string, string]> = [
  ['정말 990원이에요?', '네. 전체 풀이 한 번이 대추야자 1알, 990원이에요. 주제가 달라도 값은 같고, 미리보기는 0원이에요. 결제는 곧 열려요.'],
  ['태어난 시간을 몰라도 돼요?', '돼요. ‘모름’을 누르면 연·월·일 세 기둥으로 읽어요. 시주는 비워 두고, 지어내지 않아요.'],
  ['대추야자가 뭐예요?', '별사막에서 쓰는 풀이 값이에요. 1알이 990원이고, 여울이에게 1알을 주면 전체 풀이 하나를 읽어 줘요.'],
  ['여울이는 누구예요?', '별사막에 사는 사막여우예요. 큰 귀로 듣고, 모래 위에 별을 이어서 읽어 줘요. 기둥 계산은 만세력이 하고, 여울이는 그 결과만 말해요.'],
  ['무료로 볼 수 있는 건요?', '모든 주제의 미리보기요. 로그인 없이 생년월일만 넣으면 한 줄 요약과 점수, 짧은 풀이를 볼 수 있어요.'],
]

const below = document.querySelector('#below')
if (below) {
  const [first, ...rest] = THEMES
  below.innerHTML = `
    <button class="coupon on-card" type="button" data-open-sheet="login">
      <span class="coupon__text"><b class="display">첫 풀이 무료권</b><small>로그인하면 대추야자 1알을 드려요</small></span>
      <span class="coupon__stub" aria-hidden="true">${icon.date}<b class="display">1</b></span>
    </button>

    <section id="themes" aria-labelledby="themes-title">
      <h2 class="section-title display" id="themes-title">오늘은 어떤 별을 이어 볼까요?</h2>
      <div class="theme-grid">
        ${first ? themeCard(first, true) : ''}
        ${rest.map((theme) => themeCard(theme)).join('')}
        ${soonCard()}
      </div>
    </section>

    <div class="share-row">
      <button class="btn btn--ghost" type="button" data-testid="share" data-share-link>${icon.share}친구한테도 별 이어 주기</button>
    </div>

    <section class="faq" aria-labelledby="faq-title">
      <div class="faq__head">
        <img src="/yeoul/listen.svg" alt="귀를 쫑긋 세운 여울이" width="200" height="220" loading="lazy" />
        <h2 class="section-title display" id="faq-title">귀 쫑긋, 물어보세요</h2>
      </div>
      ${FAQ.map(([q, a]) => `<details class="faq__item"><summary>${q}${icon.chevron}</summary><p>${a}</p></details>`).join('')}
    </section>`
  below.querySelector('[data-share-link]')?.addEventListener('click', () => void shareLink())
}

const form = document.querySelector('#birth')
if (form instanceof HTMLFormElement) {
  form.innerHTML = `
    <div class="ticket__body">
      ${themeChips('new-year-2027')}
      <div class="ticket__tear" aria-hidden="true"></div>
      ${reuseButton()}
      ${personFields()}
      ${placeList}
      <p class="form-error" data-form-error role="alert" hidden></p>
      <button class="btn btn--cta" type="submit" data-testid="cta-preview">무료로 미리보기</button>
    </div>`
  wirePerson(form)
  wireReuse(form)
  startFlow({
    form,
    theme: () => {
      const picked = new FormData(form).get('theme')
      return (themeById(typeof picked === 'string' ? picked : '')?.id ?? 'new-year-2027') as ThemeId
    },
  })
}

wireSheetButtons()
