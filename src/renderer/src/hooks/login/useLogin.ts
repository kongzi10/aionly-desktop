import { loginApi } from '@renderer/api/login'
import { recordLogin } from '@renderer/services/SessionService'

enum LoginType {
  phone = 'Phone',
  Email = 'Email',
  Account = 'Account'
}

interface LoginOptions {
  loginType: LoginType
  params: object
  callback: (token: string) => void
}

// 登录钩子
export const useLogin = (options: LoginOptions) => {
  const login = async () => {
    const { data } = await loginApi(options.params)
    localStorage.setItem('token', data.access_token)
    recordLogin(data)
  }
  return { login }
}
