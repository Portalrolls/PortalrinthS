/**
 * Tauri commands reject with a serialized CommandError object
 * ({ message, code }), not a string - so String(error) prints "[object
 * Object]" and the real text ("ошибки компиляции: ...", the javac line, the
 * Gradle cause) never reaches the model. Every AI catch block reads the
 * failure through this helper instead.
 */
export function errorText(error: unknown): string {
	if (typeof error === 'string') return error
	if (error && typeof error === 'object') {
		const message = (error as { message?: unknown }).message
		if (typeof message === 'string' && message.trim()) return message
		const asError = error as Error
		if (typeof asError.message === 'string' && asError.message) return asError.message
	}
	return String(error)
}
