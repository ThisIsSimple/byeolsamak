/** Shared birth fields. prefix keeps two people on the compatibility form distinct. */
export function personFields(prefix = '', title = ''): string {
  const heading = title ? `<h2>${title}</h2>` : ''
  return `
    ${heading}
    <label>이름
      <input name="${prefix}nickname" maxlength="20" required autocomplete="nickname" />
    </label>
    <div class="row two">
      <label>성별
        <select name="${prefix}gender" required>
          <option value="female">여성</option>
          <option value="male">남성</option>
        </select>
      </label>
      <label>달력
        <select name="${prefix}calendar">
          <option value="solar">양력</option>
          <option value="lunar">음력</option>
        </select>
      </label>
    </div>
    <label class="check" data-leap="${prefix}">
      <input name="${prefix}leap" type="checkbox" /> 윤달
    </label>
    <div class="row two">
      <label>태어난 날짜
        <input name="${prefix}date" type="date" required />
      </label>
      <label>태어난 시간
        <input name="${prefix}time" type="time" />
      </label>
    </div>
    <label class="check">
      <input name="${prefix}unknown" type="checkbox" /> 시간을 몰라요
    </label>
    <div class="row two">
      <label>출생지
        <input name="${prefix}place" list="places" required placeholder="서울" />
      </label>
      <label>경도 (선택)
        <input name="${prefix}longitude" inputmode="decimal" placeholder="126.978" />
      </label>
    </div>
  `
}

export const placeList = `
  <datalist id="places">
    <option value="서울"></option>
    <option value="부산"></option>
    <option value="대구"></option>
    <option value="광주"></option>
    <option value="인천"></option>
    <option value="제주"></option>
    <option value="강릉"></option>
  </datalist>
`
