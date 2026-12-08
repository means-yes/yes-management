import { useEffect, useState } from 'react'
import { api } from '../../api/client.js'
import ErrorMessage from '../../components/common/ErrorMessage.jsx'

// ตารางสิทธิ์ของ role (Role Permission Table) Feature 1
export default function RolesPage() {
  const [roles, setRoles] = useState([])
  const [error, setError] = useState(null)

  useEffect(() => {
    api
      .get('/v1/roles')
      .then((response) => setRoles(response.data))
      .catch(setError)
  }, [])

  return (
    <section>
      <h1>ตารางสิทธิ์ของ role</h1>
      <p>แต่ละ role เทียบกับตำแหน่งใด เห็นข้อมูลขอบเขตใด และทำอะไรได้</p>
      <ErrorMessage error={error} />
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th scope="col">Role</th>
              <th scope="col">เทียบตำแหน่ง</th>
              <th scope="col">ขอบเขตข้อมูล</th>
              <th scope="col">สิทธิ์หลัก</th>
            </tr>
          </thead>
          <tbody>
            {roles.map((role) => (
              <tr key={role.code}>
                <th scope="row">{role.name}</th>
                <td>{role.position}</td>
                <td>{role.scope}</td>
                <td>
                  <ul className="plain">
                    {role.rights.map((right) => (
                      <li key={right}>{right}</li>
                    ))}
                  </ul>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}
