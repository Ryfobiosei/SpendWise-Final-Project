// Shared by the web and Expo clients. Passwords are sent only to the authenticated
// reset endpoint, never saved locally or used to replace the current session.
export async function resetFinancialData(client, { userId, password, confirmed }) {
  if (!userId) throw new Error('Sign in before resetting your data.')
  if (typeof password !== 'string' || !password || password.length > 1024)
    throw new Error('Enter your current password.')
  if (confirmed !== true)
    throw new Error('Confirm that you understand this permanently deletes your financial data.')

  const { data: sessionData, error: sessionError } = await client.auth.getSession()
  if (
    sessionError ||
    !sessionData?.session?.access_token ||
    sessionData.session.user.id !== userId
  ) {
    throw new Error(
      'Your account changed or your session expired. Sign in again before resetting your data.',
    )
  }
  const { data, error } = await client.functions.invoke('reset-financial-data', {
    headers: { Authorization: `Bearer ${sessionData.session.access_token}` },
    body: { password, confirmation: 'RESET_MY_DATA' },
  })
  if (error) {
    const status = error.context?.status
    if (status === 401)
      throw new Error('Your session expired. Sign in again before resetting your data.')
    if (status === 403)
      throw new Error('Could not verify your current password. Check it and try again.')
    if (status === 429)
      throw new Error('Too many attempts. Wait a few minutes before trying again.')
    if (status === 404)
      throw new Error(
        'Data reset has not been enabled yet. Please contact support to finish setting it up.',
      )
    if (status === 503)
      throw new Error('Data reset is temporarily unavailable. Please try again later.')
    if (error.name === 'FunctionsFetchError' || error.name === 'FunctionsRelayError') {
      throw new Error(
        'Could not reach the data reset service. Check your connection. If this continues, please contact support.',
      )
    }
    throw new Error(
      'Could not confirm the reset. Refresh your data to check its status before trying again.',
    )
  }
  if (data?.ok !== true)
    throw new Error('Could not confirm the reset. Refresh your data before trying again.')
}
