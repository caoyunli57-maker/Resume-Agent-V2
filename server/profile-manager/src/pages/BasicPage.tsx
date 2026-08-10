import { Field } from "../components/Field";
import type { Basic } from "../types";

export function BasicPage({ value, onChange }: { value: Basic; onChange: (value: Basic) => void }) {
  const fields: Array<[keyof Basic, string, string]> = [
    ["name", "姓名", "请输入姓名"], ["phone", "手机号", "请输入手机号"],
    ["email", "邮箱", "name@example.com"], ["github", "GitHub", "github.com/username"],
    ["gender", "性别", "男 / 女 / 保密"], ["birth_date", "出生日期", "YYYY-MM-DD"],
    ["identity_document_type", "证件类型", "身份证"], ["identity_document_number", "证件号码", "请输入证件号码"],
    ["phone_type", "手机号类型", "手机"], ["native_place", "籍贯", "省 / 市"],
    ["household_registration", "户籍所在地", "省 / 市 / 区县"], ["location", "现居地", "城市"],
    ["nationality", "国籍", "例如：中国"], ["ethnicity", "民族", "例如：汉族"],
    ["political_status", "政治面貌", "例如：中共党员 / 群众"], ["marital_status", "婚姻状况", "未婚 / 已婚"],
    ["blog", "个人主页 / Blog", "https://"],
    ["first_degree", "第一学历", "例如：本科"], ["highest_degree", "最高学历", "例如：硕士"],
    ["undergraduate_school", "本科院校", "本科就读学校"],
  ];
  return (
    <div className="form-grid">
      {fields.map(([key, label, placeholder]) => (
        <Field label={label} key={String(key)}>
          <input value={String(value[key] ?? "")} placeholder={placeholder} onChange={(event) => onChange({ ...value, [key]: event.target.value })} />
        </Field>
      ))}
    </div>
  );
}
