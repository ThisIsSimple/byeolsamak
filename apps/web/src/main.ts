import './styles.css'
import { startFlow } from './flow.js'
import { personFields, placeList, reuseButton, themeChips, wirePerson, wireReuse } from './form.js'
import { shareLink } from './share.js'
import { wireSheetButtons } from './sheet.js'
import { soonCard, themeById, themeCard, THEMES, type ThemeId } from './themes.js'
import { art, dateBadge, icon, mountChrome } from './ui.js'

mountChrome('안녕! 오늘은 어떤 별을 읽어볼까?')

const heroFox = document.querySelector('#hero-fox')
if (heroFox) heroFox.innerHTML = art('hero', { height: 190, cls: 'hero__yeoul', alt: '모래 언덕에 앉은 사막여우 여울이', priority: true, stage: true })

const price = document.querySelector('#hero-price')
if (price) price.innerHTML = `<span class="hero__free">미리보기 무료</span><span class="hero__paid">전체 ${dateBadge(1)} 990원</span>`

const FAQ: Array<[string, string]> = [
  ['정말 990원이에요?', '네. 전체 풀이 한 번이 대추야자 1알, 990원이에요. 주제가 달라도 값은 같고, 미리보기는 0원이에요. 결제는 곧 열려요.'],
  ['태어난 시간을 몰라도 돼요?', '돼요. ‘시간 모름’을 누르면 연·월·일 세 기둥으로 읽어요. 시주는 비워 두고, 지어내지 않아요.'],
  ['대추야자가 뭐예요?', '별사막에서 쓰는 풀이 값이에요. 1알이 990원이고, 여울이에게 1알을 주면 전체 풀이 하나를 읽어 줘요.'],
  ['여울이는 누구예요?', '별사막에 사는 사막여우예요. 큰 귀로 듣고, 모래 위에 별을 이어서 읽어 줘요. 기둥 계산은 만세력이 하고, 여울이는 그 결과만 말해요.'],
  ['무료로 볼 수 있는 건요?', '모든 주제의 미리보기요. 로그인 없이 생년월일만 넣으면 한 줄 요약과 점수, 짧은 풀이를 볼 수 있어요.'],
]

const below = document.querySelector('#below')
if (below) {
  below.innerHTML = `
    <section id="themes" class="section" aria-labelledby="themes-title">
      <h2 class="section-title" id="themes-title">오늘은 어떤 별을 이어 볼까요?</h2>
      <p class="section-sub">어느 주제든 미리보기는 무료, 전체는 대추야자 1알이에요.</p>
      <div class="theme-grid">
        ${THEMES.map((theme) => themeCard(theme)).join('')}
        ${soonCard()}
      </div>
    </section>

    <button class="coupon" type="button" data-open-sheet="login">
      ${art('expr-thanks-dates', { height: 76, cls: 'coupon__yeoul' })}
      <span class="coupon__text"><b>첫 풀이 무료권</b><small>로그인하면 대추야자 1알을 드려요</small></span>
      <span class="coupon__go" aria-hidden="true">${icon.next}</span>
    </button>

    <section class="section faq" aria-labelledby="faq-title">
      <h2 class="section-title" id="faq-title">자주 묻는 것</h2>
      ${FAQ.map(([q, a]) => `<details class="faq__item"><summary>${q}${icon.chevron}</summary><p>${a}</p></details>`).join('')}
    </section>

    <div class="share-row">
      <button class="btn btn--ghost" type="button" data-testid="share" data-share-link>${icon.share}친구한테도 별 이어 주기</button>
    </div>`
  below.querySelector('[data-share-link]')?.addEventListener('click', () => void shareLink())
}

const form = document.querySelector('#birth')
if (form instanceof HTMLFormElement) {
  form.innerHTML = `
    ${themeChips('new-year-2027')}
    ${reuseButton()}
    ${personFields()}
    ${placeList}
    <p class="form-error" data-form-error role="alert" hidden></p>
    <button class="btn btn--cta" type="submit" data-testid="cta-preview">무료로 미리보기</button>`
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
