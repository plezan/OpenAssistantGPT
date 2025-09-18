import { z } from "zod"
import { fileTypes as codeFile } from "@/lib/validations/codeInterpreter"
import { fileTypes as searchFile } from "@/lib/validations/fileSearch"

const validExtensions = [...codeFile, ...searchFile]

export const fileUploadSchema = z.object({
    filename: z.string()
        .min(1, "Filename is required")
        .refine(
            (filename: string) => {
                const extension = filename.split('.').pop()?.toLowerCase()
                return extension && validExtensions.includes(extension)
            },
            {
                message: `File extension must be one of: ${validExtensions.join(', ')}`
            }
        ),
    content: z.string()
        .min(1, "File content is required")
        .refine(
            (content: string) => {
                // Validate base64 format using regex (more reliable than Buffer)
                const base64Regex = /^[A-Za-z0-9+/]*={0,2}$/
                return base64Regex.test(content) && content.length % 4 === 0
            },
            {
                message: "Content must be valid base64 encoded data"
            }
        )
        .refine(
            (content: string) => {
                // Estimate decoded size (base64 is ~33% larger than original)
                const decodedSize = (content.length * 3) / 4
                const maxSizeInBytes = 10 * 1024 * 1024 // 10MB limit
                return decodedSize <= maxSizeInBytes
            },
            {
                message: "File size must be less than 10MB"
            }
        ),
})

export const fileUpdateSchema = fileUploadSchema

export const fileQuerySchema = z.object({
    limit: z.string().optional().transform((val?: string) => {
        if (!val) return undefined
        const num = parseInt(val, 10)
        return isNaN(num) ? undefined : Math.min(Math.max(num, 1), 100)
    }),
    offset: z.string().optional().transform((val?: string) => {
        if (!val) return undefined
        const num = parseInt(val, 10)
        return isNaN(num) ? undefined : Math.max(num, 0)
    }),
})

export type FileUpload = z.infer<typeof fileUploadSchema>
export type FileUpdate = z.infer<typeof fileUpdateSchema>
export type FileQuery = z.infer<typeof fileQuerySchema>